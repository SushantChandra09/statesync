import { describePath, formatSlot, type Change, type WorkspaceDocument } from "@statesync/shared";
import { ArrowRight } from "lucide-react";

export function ChangeList({ changes, document, empty = "No differences" }: { changes: Change[]; document: WorkspaceDocument; empty?: string }) {
  if (!changes.length) return <p className="text-xs text-muted">{empty}</p>;
  return (
    <ul className="divide-y rounded-lg border">
      {changes.map((change) => (
        <li key={change.path} className="space-y-1 p-3">
          <p className="text-xs font-medium">{describePath(change.path, document)}</p>
          <p className="font-mono text-[10px] text-muted">{change.path}</p>
          <div className="flex min-w-0 items-start gap-2 font-mono text-[11px]">
            <span className="min-w-0 flex-1 break-words rounded bg-danger/10 px-2 py-1 text-danger">{formatSlot(change.before)}</span>
            <ArrowRight size={12} className="mt-1.5 shrink-0 text-muted" />
            <span className="min-w-0 flex-1 break-words rounded bg-success/10 px-2 py-1 text-success">{formatSlot(change.after)}</span>
          </div>
        </li>
      ))}
    </ul>
  );
}
