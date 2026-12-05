import { stageLabels } from "@statesync/shared";
import { motion } from "framer-motion";
import { History, RotateCcw, X } from "lucide-react";
import { AiNote } from "@/components/ai-note";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/primitives";
import type { EngineSnapshot, WorkspaceEngine } from "@/engine/workspace-engine";
import type { ApiClient } from "@/lib/api-client";
import { errorMessage, timeAgo } from "@/lib/utils";
import { useState } from "react";

export function InterruptionNotice({ engine, snapshot }: { engine: WorkspaceEngine; snapshot: EngineSnapshot }) {
  const { interruption } = snapshot;
  if (!interruption) return null;
  return (
    <motion.section initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} role="status" className="rounded-xl border border-warning/40 bg-warning/10 p-4" aria-label="Unexpected close recovery">
      <div className="flex items-start gap-3">
        <RotateCcw size={18} className="mt-0.5 shrink-0 text-warning" />
        <div className="min-w-0 flex-1 space-y-2">
          <p className="font-medium">This workspace closed unexpectedly on this device</p>
          <p className="text-muted">Your work was restored from this device. Stage: {stageLabels[interruption.stage].toLowerCase()}. Last recorded action: {interruption.lastAction}. {interruption.pending ? `${interruption.pending} change(s) had not synced when it was reopened.` : "No changes were waiting to sync."}</p>
          <Button size="sm" variant="primary" onClick={() => engine.dismissInterruption()}>Continue working</Button>
        </div>
        <Button variant="ghost" size="icon" aria-label="Dismiss unexpected close notice" onClick={() => engine.dismissInterruption()}><X size={14} /></Button>
      </div>
    </motion.section>
  );
}

export function RecoveryBanner({ engine, snapshot, client }: { engine: WorkspaceEngine; snapshot: EngineSnapshot; client: ApiClient }) {
  const [failure, setFailure] = useState<string | null>(null);
  const { recovery, newerSession } = snapshot;
  if (!recovery && !newerSession) return null;
  const complete = recovery?.reconstruction.completeness === "complete";
  return (
    <motion.section initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} className="rounded-xl border border-primary/40 bg-primary/5 p-4" aria-label="Recovery summary">
      <div className="flex items-start gap-3">
        <History size={18} className="mt-0.5 shrink-0 text-primary" />
        <div className="min-w-0 flex-1 space-y-2">
          {recovery ? (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <p className="font-medium">{complete ? "Session restored" : "Session partially restored"} from {recovery.session.deviceName}</p>
                <Badge tone={complete ? "success" : "warning"}>{recovery.reconstruction.confidence}% confidence</Badge>
              </div>
              <p className="text-muted">You were editing “{recovery.facts.workspaceTitle}”. Your last workflow stage was {stageLabels[recovery.reconstruction.context.stage].toLowerCase()}. {recovery.facts.pendingOperations} change(s) were reported pending synchronization. Continue where you left off.</p>
              <p className="text-xs">{recovery.summary}</p>
              {recovery.reconstruction.issues.length ? <ul className="list-inside list-disc text-xs text-warning">{recovery.reconstruction.issues.map((issue) => <li key={issue.reason}>{issue.reason}</li>)}</ul> : null}
              <AiNote client={client} path="/ai/recovery-summary" body={{ sessionId: recovery.session.id }} label="AI recovery summary" />
              <Button size="sm" variant="primary" onClick={() => engine.dismissRecovery()}>Continue where I left off</Button>
            </>
          ) : newerSession ? (
            <>
              <p className="font-medium">Newer activity on {newerSession.deviceName}, {timeAgo(newerSession.lastActiveAt)}</p>
              <p className="text-xs text-muted">It was at {newerSession.stage.toLowerCase()}: {newerSession.lastAction}</p>
              <Button size="sm" variant="primary" disabled={!snapshot.online} onClick={() => void engine.resumeFrom(newerSession.id).catch((error) => setFailure(errorMessage(error)))}>Restore that context</Button>
              {failure ? <p role="alert" className="text-xs text-danger">{failure}</p> : null}
            </>
          ) : null}
        </div>
        <Button variant="ghost" size="icon" aria-label="Dismiss recovery summary" onClick={() => engine.dismissRecovery()}><X size={14} /></Button>
      </div>
    </motion.section>
  );
}
