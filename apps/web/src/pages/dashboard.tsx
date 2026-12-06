import { zodResolver } from "@hookform/resolvers/zod";
import { workspaceCreateSchema, type WorkspaceDto } from "@statesync/shared";
import { useQueryClient } from "@tanstack/react-query";
import { CloudUpload, FolderPlus, GitMerge, LayoutGrid, MonitorSmartphone, Pencil, Plus, RefreshCw, Trash2, Wifi, WifiOff } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Link, useNavigate } from "react-router-dom";
import type { z } from "zod";
import { DeviceIcon } from "@/components/status";
import { Button } from "@/components/ui/button";
import { Confirm, Dialog } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/field";
import { Badge, Card, EmptyState, Loaded, PageHeader } from "@/components/ui/primitives";
import { api, useAuth } from "@/lib/auth";
import { useActivity, useDevices, useHealth, useLocalQueue, useSessions, useWorkspaces } from "@/lib/queries";
import { useOnline } from "@/lib/use-online";
import { errorMessage, timeAgo } from "@/lib/utils";

type FormValues = z.input<typeof workspaceCreateSchema>;

function WorkspaceForm({ workspace, close }: { workspace?: WorkspaceDto; close: () => void }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [failure, setFailure] = useState<string | null>(null);
  const { register, handleSubmit, formState } = useForm<FormValues>({
    resolver: zodResolver(workspaceCreateSchema),
    defaultValues: { name: workspace?.name ?? "", description: workspace?.description ?? "", template: "sales" },
  });
  const submit = handleSubmit(async (values) => {
    try {
      if (workspace) await api.patch(`/workspaces/${workspace.id}`, { name: values.name, description: values.description });
      else navigate(`/app/workspaces/${(await api.post<WorkspaceDto>("/workspaces", values)).id}`);
      await queryClient.invalidateQueries();
      close();
    } catch (error) {
      setFailure(errorMessage(error));
    }
  });
  return (
    <form className="space-y-3" onSubmit={(event) => void submit(event)}>
      <Field label="Name" error={formState.errors.name?.message}><Input placeholder="Q4 Revenue Command Center" {...register("name")} /></Field>
      <Field label="Description" error={formState.errors.description?.message}><Input {...register("description")} /></Field>
      {workspace ? null : (
        <Field label="Starting point">
          <select className="h-9 w-full rounded-lg border bg-background px-3" {...register("template")}>
            <option value="sales">Sales analytics sample</option>
            <option value="india">Indian online store sample (₹)</option>
            <option value="blank">Blank dashboard</option>
          </select>
        </Field>
      )}
      {failure ? <p role="alert" className="text-xs text-danger">{failure}</p> : null}
      <div className="flex justify-end"><Button type="submit" variant="primary" disabled={formState.isSubmitting}>{workspace ? "Save" : "Create workspace"}</Button></div>
    </form>
  );
}

export default function Dashboard() {
  const online = useOnline();
  const queryClient = useQueryClient();
  const currentDevice = useAuth((state) => state.session?.deviceId);
  const workspaces = useWorkspaces();
  const sessions = useSessions();
  const devices = useDevices();
  const activity = useActivity();
  const health = useHealth();
  const queue = useLocalQueue();
  const [form, setForm] = useState<{ workspace?: WorkspaceDto } | null>(null);
  const pending = queue.data?.length ?? 0;
  const openConflicts = workspaces.data?.reduce((total, workspace) => total + workspace.openConflicts, 0) ?? 0;
  const lastSynced = sessions.data?.find((session) => session.deviceId === currentDevice)?.lastActiveAt;
  const recommendations = sessions.data?.filter((session) => session.deviceId !== currentDevice && session.status === "INTERRUPTED").slice(0, 3) ?? [];
  const healthLabel = !online ? "Offline" : health.error ? "Server unreachable" : openConflicts ? "Needs decisions" : pending ? "Catching up" : "Healthy";

  const metrics = [
    { icon: online ? Wifi : WifiOff, label: "Synchronization health", value: healthLabel },
    { icon: RefreshCw, label: "Last synchronized", value: timeAgo(lastSynced) },
    { icon: CloudUpload, label: "Pending on this device", value: String(pending) },
    { icon: GitMerge, label: "Open conflicts", value: String(openConflicts) },
    { icon: MonitorSmartphone, label: "Connected devices", value: String(devices.data?.filter((device) => device.connected).length ?? 0) },
  ];

  return (
    <>
      <PageHeader title="Dashboard" description="Where your work is, and what needs your attention." actions={<Button variant="primary" disabled={!online} onClick={() => setForm({})}><Plus size={14} /> New workspace</Button>} />
      <dl className="mb-6 grid grid-cols-2 overflow-hidden rounded-xl border bg-surface lg:grid-cols-5">
        {metrics.map(({ icon: Icon, label, value }) => (
          <div key={label} className="border-b border-r p-4 lg:border-b-0">
            <dt className="flex items-center gap-1.5 text-xs text-muted"><Icon size={13} /> {label}</dt>
            <dd className="mt-2 text-base font-medium">{value}</dd>
          </div>
        ))}
      </dl>
      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="space-y-6">
          <section>
            <h2 className="mb-3 font-medium">Active workspaces</h2>
            <Loaded query={workspaces}>
              {(items) => items.length === 0 ? (
                <EmptyState icon={FolderPlus} title="No workspaces yet" description="Create the India sales sample, edit it, then sign in on a second device to continue there."><Button variant="primary" onClick={() => setForm({})}>Create workspace</Button></EmptyState>
              ) : (
                <ul className="divide-y rounded-xl border bg-surface">
                  {items.map((workspace) => (
                    <li key={workspace.id} className="flex flex-wrap items-center gap-3 p-4">
                      <LayoutGrid size={16} className="text-primary" />
                      <Link to={`/app/workspaces/${workspace.id}`} className="min-w-0 flex-1 hover:text-primary">
                        <p className="truncate font-medium">{workspace.name}</p>
                        <p className="text-xs text-muted">{workspace.widgetCount} widgets · v{workspace.version} · updated {timeAgo(workspace.updatedAt)}{workspace.role === "OWNER" ? "" : ` · shared by ${workspace.ownerName}`}</p>
                      </Link>
                      {workspace.role === "OWNER" ? null : <Badge tone={workspace.role === "VIEWER" ? "warning" : "neutral"}>{workspace.role === "VIEWER" ? "View only" : "Can edit"}</Badge>}
                      {workspace.unsavedFields ? <Badge tone="warning">{workspace.unsavedFields} unsaved</Badge> : <Badge tone="success">Saved</Badge>}
                      {workspace.openConflicts ? <Badge tone="danger">{workspace.openConflicts} conflicts</Badge> : null}
                      {workspace.role === "VIEWER" ? null : <Button variant="ghost" size="icon" aria-label={`Rename ${workspace.name}`} disabled={!online} onClick={() => setForm({ workspace })}><Pencil size={13} /></Button>}
                      {workspace.role !== "OWNER" ? null : <Confirm title="Delete workspace?" description={`“${workspace.name}” and its history will be permanently deleted.`} confirmLabel="Delete" onConfirm={async () => { await api.delete(`/workspaces/${workspace.id}`); await queryClient.invalidateQueries(); }} trigger={(open) => <Button variant="ghost" size="icon" aria-label={`Delete ${workspace.name}`} disabled={!online} onClick={open}><Trash2 size={13} /></Button>} />}
                    </li>
                  ))}
                </ul>
              )}
            </Loaded>
          </section>
          <section>
            <h2 className="mb-3 font-medium">Recent sessions</h2>
            <Loaded query={sessions}>
              {(items) => items.length === 0 ? <p className="text-xs text-muted">Open a workspace to start a session.</p> : (
                <ul className="divide-y rounded-xl border bg-surface">
                  {items.slice(0, 6).map((session) => (
                    <li key={session.id}>
                      <Link to={`/app/workspaces/${session.workspaceId}`} state={session.deviceId === currentDevice ? null : { resume: session.id }} className="flex items-center gap-3 p-3 hover:bg-raised">
                        <DeviceIcon type={session.deviceType} />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate">{session.workspaceName} · {session.stage}</span>
                          <span className="block truncate text-xs text-muted">{session.deviceName} · {session.lastAction}</span>
                        </span>
                        <span className="text-xs text-muted">{timeAgo(session.lastActiveAt)}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Loaded>
          </section>
        </div>
        <div className="space-y-6">
          <section>
            <h2 className="mb-3 font-medium">Recovery recommendations</h2>
            {recommendations.length === 0 ? <p className="text-xs text-muted">No interrupted work on your other devices.</p> : recommendations.map((session) => (
              <Card key={session.id} className="mb-2">
                <p className="font-medium">Continue from {session.deviceName}</p>
                <p className="mt-1 text-xs text-muted">{session.workspaceName}: {session.stage.toLowerCase()}. {session.lastAction}.</p>
                <Button asChild size="sm" className="mt-3"><Link to={`/app/workspaces/${session.workspaceId}`} state={{ resume: session.id }}>Resume session</Link></Button>
              </Card>
            ))}
          </section>
          <section>
            <h2 className="mb-3 font-medium">Recent activity</h2>
            <Loaded query={activity}>
              {(page) => page.items.length === 0 ? <p className="text-xs text-muted">Nothing yet.</p> : (
                <ol className="space-y-3 border-l pl-4">
                  {page.items.map((entry) => (
                    <li key={entry.id}>
                      <p className="text-xs">{entry.message}</p>
                      <p className="text-[11px] text-muted">{timeAgo(entry.createdAt)}</p>
                    </li>
                  ))}
                </ol>
              )}
            </Loaded>
          </section>
          {health.data ? <p className="text-xs text-muted">AI: {health.data.ai.configured ? `Gemini (${health.data.ai.model})` : "not configured, deterministic summaries in use"}</p> : null}
        </div>
      </div>
      <Dialog open={form !== null} onOpenChange={(open) => (open ? undefined : setForm(null))} title={form?.workspace ? "Rename workspace" : "Create workspace"}>
        {form ? <WorkspaceForm workspace={form.workspace} close={() => setForm(null)} /> : null}
      </Dialog>
    </>
  );
}
