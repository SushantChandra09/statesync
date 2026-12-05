import { describePath, diffDocuments, replayOperations, type SessionDto, type WorkspaceStateDto } from "@statesync/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { History, RotateCcw } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { AiNote } from "@/components/ai-note";
import { ChangeList } from "@/components/changes";
import { DeviceIcon } from "@/components/status";
import { Button } from "@/components/ui/button";
import { Confirm, Dialog } from "@/components/ui/dialog";
import { Badge, Card, EmptyState, Loaded, PageHeader, Spinner } from "@/components/ui/primitives";
import type { QueuedOperation } from "@/engine/store";
import { api, useAuth } from "@/lib/auth";
import { useDevices, useLocalQueue, useSessions } from "@/lib/queries";
import { localStore } from "@/lib/store";
import { errorMessage, timeAgo } from "@/lib/utils";

function Comparison({ session, local }: { session: SessionDto; local: QueuedOperation[] }) {
  const state = useQuery({ queryKey: ["compare", session.workspaceId], queryFn: () => api.get<WorkspaceStateDto>(`/state/${session.workspaceId}`), gcTime: 0 });
  if (state.error) return <p role="alert" className="text-xs text-danger">{errorMessage(state.error)}</p>;
  if (!state.data) return <Spinner />;
  const working = replayOperations(state.data.document, local);
  return (
    <div className="space-y-4">
      <div>
        <h3 className="mb-2 text-xs font-medium">Saved version → current server state</h3>
        <ChangeList changes={diffDocuments(state.data.savedDocument, state.data.document)} document={state.data.document} />
      </div>
      <div>
        <h3 className="mb-2 text-xs font-medium">Server state → with this device's pending changes</h3>
        <ChangeList changes={diffDocuments(state.data.document, working)} document={working} empty="This device has no pending changes." />
      </div>
    </div>
  );
}

export default function Recovery() {
  const currentDevice = useAuth((state) => state.session?.deviceId);
  const queryClient = useQueryClient();
  const sessions = useSessions();
  const devices = useDevices();
  const queue = useLocalQueue();
  const [comparing, setComparing] = useState<SessionDto | null>(null);
  const queuedFor = (workspaceId: string) => queue.data?.filter((operation) => operation.key.endsWith(`:${workspaceId}`)).sort((left, right) => left.position - right.position) ?? [];

  const discard = async (operations: QueuedOperation[]) => {
    await localStore.operations.bulkDelete(operations.map((operation) => operation.operationId));
    await queryClient.invalidateQueries();
  };
  const orphaned = [...new Set(queue.data?.map((operation) => operation.key.split(":").at(-1) ?? "") ?? [])];

  return (
    <>
      <PageHeader title="Recovery Center" description="Every interrupted session, what can be reconstructed, and what cannot." />
      {orphaned.length ? (
        <Card className="mb-4 border-warning/40">
          <h2 className="font-medium text-warning">Changes held only on this device</h2>
          {orphaned.map((workspaceId) => {
            const operations = queuedFor(workspaceId);
            return (
              <div key={workspaceId} className="mt-3 flex flex-wrap items-center gap-3">
                <p className="min-w-0 flex-1 text-xs">{operations.length} pending operation(s): {[...new Set(operations.flatMap((operation) => operation.changes.map((change) => describePath(change.path))))].join(", ")}</p>
                <Button asChild size="sm"><Link to={`/app/workspaces/${workspaceId}`}>Open</Link></Button>
                <Confirm title="Discard local changes?" description={`${operations.length} operation(s) that were never confirmed by the server will be permanently deleted from this device.`} confirmLabel="Discard" onConfirm={() => discard(operations)} trigger={(open) => <Button size="sm" variant="danger" onClick={open}>Discard local changes</Button>} />
              </div>
            );
          })}
        </Card>
      ) : null}
      <Loaded query={sessions}>
        {(items) => items.length === 0 ? <EmptyState icon={RotateCcw} title="No sessions to recover" description="Sessions appear here once you open a workspace." /> : (
          <div className="grid gap-4 xl:grid-cols-2">
            {items.map((session) => {
              const local = queuedFor(session.workspaceId);
              const mine = session.deviceId === currentDevice;
              const lastDevice = devices.data?.find((device) => device.id === session.deviceId);
              return (
                <Card key={session.id} className="space-y-3">
                  <div className="flex items-start gap-3">
                    <DeviceIcon type={session.deviceType} size={18} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">{session.workspaceName}</p>
                      <p className="text-xs text-muted">{session.deviceName}{mine ? " (this device)" : ""} · {lastDevice?.browser} · active {timeAgo(session.lastActiveAt)}</p>
                    </div>
                    <Badge tone={session.status === "INTERRUPTED" ? "warning" : session.status === "ACTIVE" ? "success" : "neutral"}>{session.status.toLowerCase()}</Badge>
                  </div>
                  <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
                    <div><dt className="text-muted">Workflow stage</dt><dd>{session.stage}</dd></div>
                    <div><dt className="text-muted">Last known action</dt><dd className="truncate">{session.lastAction}</dd></div>
                    <div><dt className="text-muted">Pending operations</dt><dd>{mine ? local.length : `${session.pendingCount} last reported`}</dd></div>
                    <div><dt className="text-muted">Unsaved fields</dt><dd>{session.unsavedFields}</dd></div>
                    <div><dt className="text-muted">Synced version</dt><dd>{session.lastSyncedVersion} of {session.workspaceVersion}</dd></div>
                    <div><dt className="text-muted">Reconstruction</dt><dd className="capitalize">{session.completeness}</dd></div>
                  </dl>
                  <div>
                    <div className="mb-1 flex justify-between text-xs"><span className="text-muted">Recovery confidence</span><span>{session.confidence}%</span></div>
                    <div className="h-1.5 rounded bg-raised" role="progressbar" aria-valuenow={session.confidence} aria-valuemin={0} aria-valuemax={100}><div className={`h-full rounded ${session.confidence >= 80 ? "bg-success" : "bg-warning"}`} style={{ width: `${session.confidence}%` }} /></div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button asChild variant="primary" size="sm"><Link to={`/app/workspaces/${session.workspaceId}`} state={mine ? null : { resume: session.id }}>Resume session</Link></Button>
                    <Button size="sm" onClick={() => setComparing(session)}>Compare versions</Button>
                    <Button asChild size="sm"><Link to={`/app/history/${session.workspaceId}`}><History size={13} /> Restore previous version</Link></Button>
                  </div>
                  <AiNote client={api} path="/ai/recovery-summary" body={{ sessionId: session.id, localPendingCount: mine ? local.length : 0 }} label="Summarize reconstructed state" />
                </Card>
              );
            })}
          </div>
        )}
      </Loaded>
      <Dialog open={comparing !== null} onOpenChange={(open) => (open ? undefined : setComparing(null))} title="Compare versions" description={comparing?.workspaceName}>
        {comparing ? <Comparison session={comparing} local={queuedFor(comparing.workspaceId)} /> : null}
      </Dialog>
    </>
  );
}
