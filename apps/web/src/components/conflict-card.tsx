import { documentSchema, formatSlot, readSlot, repairWidgetOrder, writeSlot, type ConflictDto, type Slot, type WorkspaceDocument, type WorkspaceStateDto } from "@statesync/shared";
import { useState } from "react";
import type { ApiClient } from "@/lib/api-client";
import { deviceOptions } from "@/lib/conflict-options";
import { cn, errorMessage, formatDateTime } from "@/lib/utils";
import { AiNote } from "./ai-note";
import { conflictTone } from "./status";
import { Button } from "./ui/button";
import { Textarea } from "./ui/field";
import { Badge, Card } from "./ui/primitives";

const MANUAL = "manual";

const editable = (slot: Slot) => (!slot.present ? "" : typeof slot.value === "string" ? slot.value : JSON.stringify(slot.value, null, 2));

function parseManual(text: string, sample: Slot): unknown {
  return typeof sample.value === "string" ? text : JSON.parse(text);
}

function Version({ title, note, slot, selected }: { title: string; note: string; slot: Slot; selected?: boolean }) {
  return (
    <div className={cn("min-w-0 rounded-lg border bg-background p-3", selected && "border-primary ring-1 ring-primary")}>
      <p className="break-words text-sm font-medium">{title}</p>
      <pre className="my-1.5 max-h-40 overflow-auto whitespace-pre-wrap break-words font-mono text-sm">{formatSlot(slot)}</pre>
      <p className="text-xs text-muted">{note}</p>
    </div>
  );
}

interface Props {
  conflicts: ConflictDto[];
  client: ApiClient;
  currentDeviceId?: string | null;
  document?: WorkspaceDocument;
  onResolved: (state: WorkspaceStateDto) => void | Promise<void>;
  onStale: () => void;
}

export function ConflictCard({ conflicts, client, currentDeviceId, document, onResolved, onStale }: Props) {
  const conflict = conflicts[0]!;
  const open = conflict.status === "OPEN";
  const options = deviceOptions(conflicts, currentDeviceId);
  const [choice, setChoice] = useState<string | null>(null);
  const [manual, setManual] = useState(() => editable(conflict.latest.present ? conflict.latest : conflict.local));
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const selected = options.find((option) => option.key === choice);

  let preview: Slot | null = selected?.slot ?? null;
  let previewError: string | null = null;
  try {
    if (choice === MANUAL) preview = { present: true, value: parseManual(manual, conflict.local.present ? conflict.local : conflict.latest) };
  } catch {
    previewError = "The merged value is not valid JSON";
  }
  const reconstructed = preview && document ? documentSchema.safeParse(repairWidgetOrder(writeSlot(document, conflict.path, preview))) : null;
  if (reconstructed && !reconstructed.success) previewError = reconstructed.error.issues[0]?.message ?? "The value is not valid for this field";

  const resolve = async () => {
    if (!choice || !preview) return;
    const target = selected?.conflictId ?? conflict.id;
    setBusy(true);
    setFailure(null);
    try {
      const state = await client.post<WorkspaceStateDto>(`/conflicts/${target}/resolve`, {
        choice: selected?.choice ?? MANUAL,
        value: selected ? undefined : preview.value,
        observedRemote: conflict.latest,
        alsoResolve: conflicts.map((item) => item.id).filter((id) => id !== target),
      });
      await onResolved(state);
    } catch (error) {
      setFailure(errorMessage(error));
      onStale();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="space-y-4" data-testid="conflict-card">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="font-medium">{conflict.field}</p>
          <p className="text-xs text-muted">{conflict.workspaceName} · {formatDateTime(conflict.createdAt)} · detected at server version {conflict.serverVersion} (now {conflict.workspaceVersion})</p>
        </div>
        <Badge tone={conflictTone(conflict.status)}>{open ? `${options.length} versions, you decide` : "Resolved"}</Badge>
      </div>
      <p className="text-sm text-muted">Before these edits: <span className="break-words font-mono text-foreground">{formatSlot(conflict.base)}</span></p>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {open ? options.map((option) => <Version key={option.key} title={option.label} note={option.note} slot={option.slot} selected={choice === option.key} />) : (
          <>
            <Version title={conflict.localDevice} note="Submitted this value" slot={conflict.local} />
            <Version title={conflict.remoteDevice} note="Saved first" slot={conflict.remote} />
            <Version title="Final value" note="After your decision" slot={conflict.resolved ?? conflict.latest} selected />
          </>
        )}
      </div>
      {open ? (
        <>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Resolution options">
            {[...options, { key: MANUAL, label: "" }].map((option) => (
              <Button key={option.key} size="sm" className="h-auto min-h-8 whitespace-normal py-1.5 text-left" variant={choice === option.key ? "primary" : "secondary"} aria-pressed={choice === option.key} onClick={() => setChoice(option.key)}>
                {option.key === MANUAL ? "Merge manually" : `Keep ${option.label}`}
              </Button>
            ))}
          </div>
          {choice === MANUAL ? <Textarea aria-label="Merged value" className="font-mono text-xs" value={manual} onChange={(event) => setManual(event.target.value)} /> : null}
          {preview ? (
            <div className="rounded-lg border border-primary/30 p-3">
              <p className="text-xs text-muted">Final value for {conflict.field}</p>
              <pre className="mt-1 whitespace-pre-wrap break-words font-mono text-sm">{formatSlot(reconstructed?.success ? readSlot(reconstructed.data, conflict.path) : preview)}</pre>
              {reconstructed?.success ? <p className="mt-2 text-xs text-success">Document validates with {reconstructed.data.data.widgetOrder.length} widgets.</p> : null}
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
