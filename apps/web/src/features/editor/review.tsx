import { diffDocuments, suggestNextAction, type WorkspaceStateDto } from "@statesync/shared";
import { Check, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { AiNote } from "@/components/ai-note";
import { ChangeList } from "@/components/changes";
import { Button } from "@/components/ui/button";
import { Confirm } from "@/components/ui/dialog";
import { Input } from "@/components/ui/field";
import { Card } from "@/components/ui/primitives";
import type { EngineSnapshot, WorkspaceEngine } from "@/engine/workspace-engine";
import type { ApiClient } from "@/lib/api-client";
import { errorMessage } from "@/lib/utils";
import { editDocument } from "./actions";

export function Review({ engine, snapshot, client }: { engine: WorkspaceEngine; snapshot: EngineSnapshot; client: ApiClient }) {
  const [label, setLabel] = useState("");
  const [followUp, setFollowUp] = useState("");
  const [message, setMessage] = useState<{ tone: string; text: string } | null>(null);
  const unsaved = diffDocuments(snapshot.savedDocument, snapshot.document);
  const actions = Object.values(snapshot.document.pendingActions);

  const save = async () => {
    setMessage(null);
    try {
      await engine.synchronize();
      const current = engine.getSnapshot();
      if (current.queue.length || !current.online) throw new Error("Reconnect and finish synchronizing before saving a version.");
      engine.adopt(await client.post<WorkspaceStateDto>("/state/snapshot", { workspaceId: engine.workspaceId, label: label.trim() || "Reviewed version", expectedVersion: current.version }));
      setLabel("");
      setMessage({ tone: "text-success", text: "Version saved." });
    } catch (error) {
      setMessage({ tone: "text-danger", text: errorMessage(error) });
    }
  };

  const addFollowUp = () => {
    if (!followUp.trim()) return;
    const id = `a-${crypto.randomUUID().slice(0, 12)}`;
    editDocument(engine, "Added a follow-up", (draft) => void (draft.pendingActions[id] = { id, type: "follow-up", label: followUp.trim().slice(0, 160), createdAt: new Date().toISOString() }));
    setFollowUp("");
  };

  return (
    <Card className="space-y-4">
      <h2 className="font-medium">Final review</h2>
      <p className="text-xs text-muted">Suggested next step: {suggestNextAction(snapshot.document, snapshot.context, snapshot.queue.length, snapshot.openConflicts.length)}</p>
      <div>
        <h3 className="mb-2 text-xs font-medium text-muted">Unsaved changes since the last saved version ({unsaved.length})</h3>
        <div className="max-h-64 overflow-y-auto"><ChangeList changes={unsaved} document={snapshot.document} empty="Everything matches the saved version." /></div>
      </div>
      <div className="space-y-2">
        <h3 className="text-xs font-medium text-muted">Pending actions</h3>
        {actions.map((action) => (
          <div key={action.id} className="flex items-center gap-2 text-xs">
            <span className="flex-1">{action.label}</span>
            <Button size="icon" variant="ghost" aria-label={`Complete ${action.label}`} onClick={() => editDocument(engine, "Completed a follow-up", (draft) => void delete draft.pendingActions[action.id])}><Check size={13} /></Button>
          </div>
        ))}
        <form className="flex gap-2" onSubmit={(event) => { event.preventDefault(); addFollowUp(); }}>
          <Input aria-label="New follow-up" placeholder="Add a follow-up to finish later" value={followUp} onChange={(event) => setFollowUp(event.target.value)} />
          <Button type="submit" size="icon" className="h-9 w-9" aria-label="Add follow-up"><Plus size={14} /></Button>
        </form>
      </div>
      <div className="flex flex-wrap gap-2">
        <Input aria-label="Version label" className="max-w-xs" placeholder="Version label" value={label} maxLength={100} onChange={(event) => setLabel(event.target.value)} />
        <Button variant="primary" disabled={!snapshot.online} onClick={() => void save()}>Save version</Button>
        <Confirm title="Revert unsaved changes?" description="The dashboard returns to the last saved version. This revert is itself recorded in history." confirmLabel="Revert" onConfirm={() => editDocument(engine, "Reverted to saved version", (draft) => void Object.assign(draft, structuredClone(snapshot.savedDocument)))} trigger={(open) => <Button disabled={!unsaved.length} onClick={open}><Trash2 size={13} /> Revert</Button>} />
      </div>
      {message ? <p role="status" className={`text-xs ${message.tone}`}>{message.text}</p> : null}
      {snapshot.sessionId ? <AiNote client={client} path="/ai/next-action" body={{ sessionId: snapshot.sessionId, localPendingCount: snapshot.queue.length }} label="Ask AI what to do next" /> : null}
    </Card>
  );
}
