import { motion } from "framer-motion";
import { History, RotateCcw, X, type LucideIcon } from "lucide-react";
import { useState, type ReactNode } from "react";
import { AiNote } from "@/components/ai-note";
import { StageTrack } from "@/components/stage-track";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/primitives";
import type { EngineSnapshot, WorkspaceEngine } from "@/engine/workspace-engine";
import type { ApiClient } from "@/lib/api-client";
import { cn, errorMessage, timeAgo } from "@/lib/utils";

interface NoticeProps {
  label: string;
  icon: LucideIcon;
  tone: "warning" | "primary";
  title: string;
  subtitle: string;
  dismissLabel: string;
  onDismiss: () => void;
  children: ReactNode;
}

function Notice({ label, icon: Icon, tone, title, subtitle, dismissLabel, onDismiss, children }: NoticeProps) {
  return (
    <motion.section initial={{ opacity: 0, y: -16 }} animate={{ opacity: 1, y: 0 }} aria-label={label} className={cn("overflow-hidden rounded-2xl border-2 bg-raised shadow-2xl shadow-black/60", tone === "warning" ? "border-warning" : "border-primary")}>
      <header className={cn("flex items-start gap-3 p-4 sm:px-5", tone === "warning" ? "bg-warning/15" : "bg-primary/15")}>
        <span className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-full text-background", tone === "warning" ? "bg-warning" : "bg-primary")}><Icon size={20} /></span>
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-semibold leading-snug text-foreground sm:text-xl">{title}</h2>
          <p className="mt-0.5 text-sm text-foreground/85">{subtitle}</p>
        </div>
        <Button variant="ghost" size="icon" className="text-foreground" aria-label={dismissLabel} onClick={onDismiss}><X size={16} /></Button>
      </header>
      <div className="space-y-4 p-4 sm:px-5">{children}</div>
    </motion.section>
  );
}

const Fact = ({ name, value }: { name: string; value: string }) => (
  <div className="rounded-xl border bg-background p-3">
    <dt className="text-xs text-muted">{name}</dt>
    <dd className="mt-1 break-words text-sm font-medium text-foreground">{value}</dd>
  </div>
);

export function InterruptionNotice({ engine, snapshot }: { engine: WorkspaceEngine; snapshot: EngineSnapshot }) {
  const { interruption } = snapshot;
  if (!interruption) return null;
  return (
    <Notice label="Unexpected close recovery" icon={RotateCcw} tone="warning" title="Welcome back. Your place is saved." subtitle="This workspace closed unexpectedly on this device." dismissLabel="Dismiss unexpected close notice" onDismiss={() => engine.dismissInterruption()}>
      <StageTrack stage={interruption.stage} />
      <dl className="grid gap-2 sm:grid-cols-2">
        <Fact name="Last thing you did" value={interruption.lastAction} />
        <Fact name="When you reopened" value={interruption.pending ? `${interruption.pending} change(s) were still waiting to sync` : "No changes were waiting to sync"} />
      </dl>
      <Button variant="primary" size="lg" className="w-full" onClick={() => engine.dismissInterruption()}>Continue working</Button>
    </Notice>
  );
}

export function RecoveryBanner({ engine, snapshot, client }: { engine: WorkspaceEngine; snapshot: EngineSnapshot; client: ApiClient }) {
  const [failure, setFailure] = useState<string | null>(null);
  const { recovery, newerSession } = snapshot;
  if (recovery) {
    const complete = recovery.reconstruction.completeness === "complete";
    return (
      <Notice label="Recovery summary" icon={History} tone="primary" title={`${complete ? "Session restored" : "Session partially restored"} from ${recovery.session.deviceName}`} subtitle={`You were editing “${recovery.facts.workspaceTitle}”. Continue where you left off.`} dismissLabel="Dismiss recovery summary" onDismiss={() => engine.dismissRecovery()}>
        <StageTrack stage={recovery.reconstruction.context.stage} />
        <dl className="grid gap-2 sm:grid-cols-2">
          <Fact name="Waiting to sync" value={`${recovery.facts.pendingOperations} change(s) reported`} />
          <Fact name="Recovery confidence" value={`${recovery.reconstruction.confidence}%`} />
        </dl>
        {recovery.reconstruction.issues.length ? (
          <div className="rounded-xl border border-warning/50 bg-warning/10 p-3">
            <p className="text-sm font-medium text-warning">Please note</p>
            <ul className="mt-1 list-inside list-disc text-sm text-foreground">{recovery.reconstruction.issues.map((issue) => <li key={issue.reason}>{issue.reason}</li>)}</ul>
          </div>
        ) : null}
        <p className="text-sm leading-relaxed text-foreground/85">{recovery.summary}</p>
        <div className="flex flex-wrap items-start gap-2">
          <Button variant="primary" size="lg" onClick={() => engine.dismissRecovery()}>Continue where I left off</Button>
          <AiNote client={client} path="/ai/recovery-summary" body={{ sessionId: recovery.session.id }} label="AI recovery summary" />
        </div>
      </Notice>
    );
  }
  if (!newerSession) return null;
  return (
    <Notice label="Recovery summary" icon={History} tone="primary" title={`You have newer work on ${newerSession.deviceName}`} subtitle={`Last active ${timeAgo(newerSession.lastActiveAt)}.`} dismissLabel="Dismiss recovery summary" onDismiss={() => engine.dismissRecovery()}>
      <dl className="grid gap-2 sm:grid-cols-2">
        <Fact name="Where it was" value={newerSession.stage} />
        <Fact name="Last thing done there" value={newerSession.lastAction} />
      </dl>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="primary" size="lg" disabled={!snapshot.online} onClick={() => void engine.resumeFrom(newerSession.id).catch((error) => setFailure(errorMessage(error)))}>Restore that context</Button>
        <Badge>Your changes stay safe</Badge>
      </div>
      {failure ? <p role="alert" className="text-sm text-danger">{failure}</p> : null}
    </Notice>
  );
}

export function Notices({ engine, snapshot, client, floating }: { engine: WorkspaceEngine; snapshot: EngineSnapshot; client: ApiClient; floating: boolean }) {
  if (!snapshot.interruption && !snapshot.recovery && !snapshot.newerSession) return null;
  return (
    <div className={cn("space-y-3", floating && "fixed inset-x-3 top-3 z-30 mx-auto max-h-[calc(100dvh-1.5rem)] max-w-2xl overflow-y-auto rounded-2xl")}>
      <InterruptionNotice engine={engine} snapshot={snapshot} />
      <RecoveryBanner engine={engine} snapshot={snapshot} client={client} />
    </div>
  );
}
