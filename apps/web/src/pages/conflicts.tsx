import type { ConflictDto, WorkspaceStateDto } from "@statesync/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { GitMerge } from "lucide-react";
import { useState } from "react";
import { ConflictCard } from "@/components/conflict-card";
import { Button } from "@/components/ui/button";
import { EmptyState, Loaded, PageHeader } from "@/components/ui/primitives";
import { api, useAuth } from "@/lib/auth";
import { groupConflicts } from "@/lib/conflict-options";
import { useConflicts } from "@/lib/queries";

function Item({ group }: { group: ConflictDto[] }) {
  const conflict = group[0]!;
  const currentDeviceId = useAuth((auth) => auth.session?.deviceId);
  const queryClient = useQueryClient();
  const state = useQuery({ queryKey: ["conflict-state", conflict.workspaceId, conflict.workspaceVersion], enabled: conflict.status === "OPEN", queryFn: () => api.get<WorkspaceStateDto>(`/state/${conflict.workspaceId}`) });
  const refresh = () => queryClient.invalidateQueries();
  return <ConflictCard conflicts={group} client={api} currentDeviceId={currentDeviceId} document={state.data?.document} onResolved={refresh} onStale={() => void refresh()} />;
}

export default function Conflicts() {
  const conflicts = useConflicts();
  const [status, setStatus] = useState<ConflictDto["status"]>("OPEN");
  return (
    <>
      <PageHeader title="Conflict Resolution Center" description="Concurrent edits to the same field are preserved until you decide." actions={
        <div className="flex gap-1">
          {(["OPEN", "RESOLVED"] as const).map((option) => <Button key={option} size="sm" variant={status === option ? "secondary" : "ghost"} aria-pressed={status === option} onClick={() => setStatus(option)}>{option === "OPEN" ? "Open" : "Resolved"}</Button>)}
        </div>
      } />
      <Loaded query={conflicts}>
        {(items) => {
          const visible = items.filter((conflict) => conflict.status === status);
          return visible.length === 0 ? <EmptyState icon={GitMerge} title={status === "OPEN" ? "No open conflicts" : "Nothing resolved yet"} description="Independent edits merge automatically. Only same-field edits arrive here." /> : <div className="space-y-4">{groupConflicts(visible).map((group) => <Item key={group.map((item) => `${item.id}:${item.workspaceVersion}`).join()} group={group} />)}</div>;
        }}
      </Loaded>
    </>
  );
}
