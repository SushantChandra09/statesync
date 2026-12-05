import { documentSchema, formatSlot, readSlot, repairWidgetOrder, writeSlot, type ConflictDto, type Slot, type WorkspaceDocument, type WorkspaceStateDto } from "@statesync/shared";
import { useState } from "react";
import type { ApiClient } from "@/lib/api-client";
import { errorMessage, formatDateTime } from "@/lib/utils";
import { AiNote } from "./ai-note";
import { conflictTone } from "./status";
import { Button } from "./ui/button";
import { Textarea } from "./ui/field";
import { Badge, Card } from "./ui/primitives";

type Choice = "local" | "remote" | "manual";

const editable = (slot: Slot) => (!slot.present ? "" : typeof slot.value === "string" ? slot.value : JSON.stringify(slot.value, null, 2));

function parseManual(text: string, sample: Slot): unknown {
  return typeof sample.value === "string" ? text : JSON.parse(text);
}

interface Props {
  conflict: ConflictDto;
  client: ApiClient;
  document?: WorkspaceDocument;
  onResolved: (state: WorkspaceStateDto) => void | Promise<void>;
  onStale: () => void;
}

export function ConflictCard({ conflict, client, document, onResolved, onStale }: Props) {
  const [choice, setChoice] = useState<Choice | null>(null);
  const [manual, setManual] = useState(() => editable(conflict.latest.present ? conflict.latest : conflict.local));
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  let preview: Slot | null = null;
  let previewError: string | null = null;
  try {
    if (choice === "local") preview = conflict.local;
    if (choice === "remote") preview = conflict.latest;
    if (choice === "manual") preview = { present: true, value: parseManual(manual, conflict.local.present ? conflict.local : conflict.latest) };
  } catch {
    previewError = "The merged value is not valid JSON";
  }
  const reconstructed = preview && document ? documentSchema.safeParse(repairWidgetOrder(writeSlot(document, conflict.path, preview))) : null;
  if (reconstructed && !reconstructed.success) previewError = reconstructed.error.issues[0]?.message ?? "The value is not valid for this field";

  const resolve = async () => {
    if (!choice || !preview) return;
    setBusy(true);
    setFailure(null);
    try {
      const state = await client.post<WorkspaceStateDto>(`/conflicts/${conflict.id}/resolve`, { choice, value: choice === "manual" ? preview.value : undefined, observedRemote: conflict.latest });
      await onResolved(state);
    } catch (error) {
      setFailure(errorMessage(error));
      onStale();
    } finally {
      setBusy(false);
    }
  };

  const columns: { title: string; device: string; slot: Slot }[] = [
    { title: "Previous value", device: "Common starting point", slot: conflict.base },
    { title: "Incoming (local) value", device: conflict.localDevice, slot: conflict.local },
    { title: "Latest server value", device: conflict.remoteDevice, slot: conflict.latest },
  ];

  return (
    <Card className="space-y-4" data-testid="conflict-card">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="font-medium">{conflict.field}</p>
          <p className="text-xs text-muted">{conflict.workspaceName} · {formatDateTime(conflict.createdAt)} · detected at server version {conflict.serverVersion} (now {conflict.workspaceVersion})</p>
        </div>
        <Badge tone={conflictTone(conflict.status)}>{conflict.status === "OPEN" ? "Needs decision" : `Resolved: ${conflict.resolution}`}</Badge>
      </div>
      <div className="grid gap-2 md:grid-cols-3">
        {columns.map((column) => (
          <div key={column.title} className="min-w-0 rounded-lg border bg-background p-3">
            <p className="text-[11px] text-muted">{column.title}</p>
            <pre className="my-1.5 max-h-40 overflow-auto whitespace-pre-wrap break-words font-mono text-xs">{formatSlot(column.slot)}</pre>
            <p className="text-[11px] text-muted">{column.device}</p>
          </div>
        ))}
      </div>
      {conflict.status === "OPEN" ? (
        <>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Resolution options">
            {(["local", "remote", "manual"] as const).map((option) => (
              <Button key={option} size="sm" variant={choice === option ? "primary" : "secondary"} aria-pressed={choice === option} onClick={() => setChoice(option)}>
                {option === "local" ? "Keep local" : option === "remote" ? "Keep remote" : "Merge manually"}
              </Button>
            ))}
          </div>
          {choice === "manual" ? <Textarea aria-label="Merged value" className="font-mono text-xs" value={manual} onChange={(event) => setManual(event.target.value)} /> : null}
          {preview ? (
            <div className="rounded-lg border border-primary/30 p-3">
              <p className="text-[11px] text-muted">Final reconstructed state for {conflict.field}</p>
              <pre className="mt-1 whitespace-pre-wrap break-words font-mono text-xs">{formatSlot(reconstructed?.success ? readSlot(reconstructed.data, conflict.path) : preview)}</pre>
              {reconstructed?.success ? <p className="mt-2 text-[11px] text-success">Document validates with {reconstructed.data.data.widgetOrder.length} widgets.</p> : null}
            </div>
          ) : null}
          {previewError ?? failure ? <p role="alert" className="text-xs text-danger">{previewError ?? failure}</p> : null}
          <Button variant="primary" size="sm" disabled={!preview || previewError !== null || busy} onClick={() => void resolve()}>{busy ? "Applying…" : "Apply resolution"}</Button>
          <AiNote client={client} path="/ai/conflict-explanation" body={{ conflictId: conflict.id }} label="Explain this conflict" />
        </>
      ) : null}
    </Card>
  );
}
