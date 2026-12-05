import { diffDocuments, type Paged, type SnapshotDetailDto, type SnapshotDto, type WorkspaceStateDto } from "@statesync/shared";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { History } from "lucide-react";
import { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { ChangeList } from "@/components/changes";
import { Button } from "@/components/ui/button";
import { Confirm } from "@/components/ui/dialog";
import { Select } from "@/components/ui/field";
import { Badge, Card, EmptyState, Loaded, PageHeader, Spinner } from "@/components/ui/primitives";
import { api } from "@/lib/auth";
import { useWorkspaces } from "@/lib/queries";
import { errorMessage, formatDateTime } from "@/lib/utils";

const useSnapshot = (workspaceId: string, id: string | null) =>
  useQuery({ queryKey: ["snapshot", id], enabled: id !== null, queryFn: () => api.get<SnapshotDetailDto>(`/state/${workspaceId}/history/${id}`) });

function Detail({ workspaceId, selected, compared }: { workspaceId: string; selected: string; compared: string | null }) {
  const queryClient = useQueryClient();
  const first = useSnapshot(workspaceId, selected);
  const second = useSnapshot(workspaceId, compared);
  const current = useQuery({ queryKey: ["history-current", workspaceId], queryFn: () => api.get<WorkspaceStateDto>(`/state/${workspaceId}`) });
  const failure = first.error ?? second.error ?? current.error;
  if (failure) return <p role="alert" className="text-danger">{errorMessage(failure)}</p>;
  if (!first.data || !current.data || (compared && !second.data)) return <Spinner />;
  const version = first.data;
  const restore = async () => {
    await api.post(`/state/${workspaceId}/restore`, { snapshotId: version.id, expectedVersion: current.data.version });
    await queryClient.invalidateQueries();
  };
  return (
    <Card className="space-y-4">
      <div>
        <p className="font-medium">Version {version.version}: {version.label}</p>
        <p className="text-xs text-muted">{version.deviceName} · {formatDateTime(version.createdAt)}</p>
      </div>
      {second.data ? (
        <div>
          <h3 className="mb-2 text-xs font-medium">Comparison: version {version.version} → version {second.data.version}</h3>
          <ChangeList changes={diffDocuments(version.document, second.data.document)} document={second.data.document} />
        </div>
      ) : (
        <>
          <div>
            <h3 className="mb-2 text-xs font-medium">Fields changed in this version</h3>
            <ChangeList changes={version.changes} document={version.document} empty="This entry is a full snapshot with no field changes." />
          </div>
          <div>
            <h3 className="mb-2 text-xs font-medium">What restoring would change now</h3>
            <ChangeList changes={diffDocuments(current.data.document, version.document)} document={current.data.document} empty="This version matches the current state." />
          </div>
        </>
      )}
      <details className="text-xs">
        <summary className="cursor-pointer text-muted">Inspect full snapshot</summary>
        <pre className="mt-2 max-h-72 overflow-auto rounded-lg border bg-background p-3 font-mono text-[11px]">{JSON.stringify(version.document, null, 2)}</pre>
      </details>
      <Confirm title={`Restore version ${version.version}?`} description="The current state stays in history. All connected devices receive the restored state." confirmLabel="Restore" onConfirm={restore} trigger={(open) => <Button variant="primary" disabled={!diffDocuments(current.data.document, version.document).length} onClick={open}>Restore this version</Button>} />
    </Card>
  );
}

function Timeline({ workspaceId }: { workspaceId: string }) {
  const [selected, setSelected] = useState<string | null>(null);
  const [compared, setCompared] = useState<string | null>(null);
  const history = useInfiniteQuery({
    queryKey: ["history", workspaceId],
    initialPageParam: "",
    queryFn: ({ pageParam }) => api.get<Paged<SnapshotDto>>(`/state/${workspaceId}/history?limit=15${pageParam ? `&cursor=${pageParam}` : ""}`),
    getNextPageParam: (page) => page.nextCursor,
  });
  return (
    <Loaded query={history}>
      {(data) => (
        <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 lg:grid-cols-[24rem_minmax(0,1fr)]">
          <div>
            <ol className="divide-y rounded-xl border bg-surface">
              {data.pages.flatMap((page) => page.items).map((entry) => (
                <li key={entry.id} className={`flex items-center gap-2 p-3 ${selected === entry.id ? "bg-raised" : ""}`}>
                  <button type="button" className="min-w-0 flex-1 text-left" onClick={() => { setSelected(entry.id); setCompared(null); }}>
                    <span className="flex items-center gap-2"><Badge tone={entry.kind === "CHECKPOINT" ? "success" : entry.kind === "SYNC" ? "neutral" : "primary"}>v{entry.version} · {entry.kind.toLowerCase()}</Badge></span>
                    <span className="mt-1 block truncate">{entry.label}</span>
                    <span className="block text-xs text-muted">{entry.deviceName} · {formatDateTime(entry.createdAt)} · {entry.changedPaths.length} field(s)</span>
                  </button>
                  <Button size="sm" variant={compared === entry.id ? "primary" : "ghost"} disabled={!selected || selected === entry.id} onClick={() => setCompared(compared === entry.id ? null : entry.id)}>Compare</Button>
                </li>
              ))}
            </ol>
            {history.hasNextPage ? <Button className="mt-3 w-full" disabled={history.isFetchingNextPage} onClick={() => void history.fetchNextPage()}>Load older versions</Button> : null}
          </div>
          {selected ? <Detail workspaceId={workspaceId} selected={selected} compared={compared} /> : <EmptyState icon={History} title="Select a version" description="Inspect changed fields, compare two versions, or restore one." />}
        </div>
      )}
    </Loaded>
  );
}

export default function HistoryPage() {
  const { workspaceId } = useParams();
  const navigate = useNavigate();
  const workspaces = useWorkspaces();
  return (
    <>
      <PageHeader title="Version history" description="Every state change, with the device that produced it." />
      <Loaded query={workspaces}>
        {(items) => {
          const active = workspaceId ?? items[0]?.id;
          if (!active) return <EmptyState icon={History} title="No history yet" description="Create a workspace first." />;
          return (
            <>
              <Select aria-label="Workspace" className="mb-4 max-w-sm" value={active} options={items.map((item) => item.id)} labels={Object.fromEntries(items.map((item) => [item.id, item.name]))} onValueChange={(id) => navigate(`/app/history/${id}`)} />
              <Timeline key={active} workspaceId={active} />
            </>
          );
        }}
      </Loaded>
    </>
  );
}
