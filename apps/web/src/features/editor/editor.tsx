import { stageIds, stageLabels } from "@statesync/shared";
import { Calculator as CalculatorIcon, ChevronLeft, ChevronRight, Eye, PanelLeft, PanelRight, Users } from "lucide-react";
import { useState } from "react";
import { ConflictCard } from "@/components/conflict-card";
import { groupConflicts } from "@/lib/conflict-options";
import { SyncBadge } from "@/components/status";
import { Button } from "@/components/ui/button";
import { Badge, Spinner } from "@/components/ui/primitives";
import type { WorkspaceEngine } from "@/engine/workspace-engine";
import type { ApiClient } from "@/lib/api-client";
import { ShareDialog, roleSummary } from "@/features/share/share-dialog";
import { cn, timeAgo } from "@/lib/utils";
import { Canvas } from "./canvas";
import { DataPanel } from "./data-panel";
import { AddWidgetDialog, Calculator, FilterBar, Inspector, Library } from "./panels";
import { Notices } from "./recovery-banner";
import { Review } from "./review";
import { useEngine } from "./use-engine";

export function Editor({ engine, client, floatingNotices = false, currentDeviceId, dataEntry = false, share }: { engine: WorkspaceEngine; client: ApiClient; floatingNotices?: boolean; currentDeviceId?: string; dataEntry?: boolean; share?: { onLeft: () => void } }) {
  const snapshot = useEngine(engine);
  const [sharing, setSharing] = useState(false);
  if (snapshot.loadError) return <div role="alert" className="rounded-xl border border-danger/30 p-6 text-danger">{snapshot.loadError} <Button size="sm" className="ml-3" onClick={() => void engine.load()}>Retry</Button></div>;
  if (!snapshot.ready) return <Spinner label="Reconstructing your workspace" />;
  const { context } = snapshot;
  const stageIndex = stageIds.indexOf(context.stage);
  const goTo = (index: number) => {
    const stage = stageIds[index];
    if (!stage) return;
    engine.updateContext({ stage, lastAction: `Moved to ${stageLabels[stage].toLowerCase()}`, ...(stage === "configuration" ? { activeTab: "data" as const, panels: { ...context.panels, inspector: true } } : {}) });
  };
  const toggle = (panel: "library" | "inspector" | "calculator") => engine.updateContext({ panels: { ...context.panels, [panel]: !context.panels[panel] } });
  const editing = context.stage !== "preview" && context.stage !== "review";
  const readOnly = snapshot.role === "VIEWER";
  const showLibrary = editing && !readOnly && context.panels.library;
  const showSide = editing && (context.panels.inspector || context.panels.calculator);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="mr-auto min-w-0">
          <h1 className="truncate text-lg font-semibold">{snapshot.document.data.title || "Untitled dashboard"}</h1>
          <p className="text-xs text-muted">Server version {snapshot.version} · saved version {snapshot.savedVersion} · synced {timeAgo(snapshot.lastSyncedAt)} · {context.lastAction}</p>
        </div>
        <SyncBadge status={snapshot.syncStatus} pending={snapshot.queue.length} />
        {snapshot.role !== "OWNER" ? <Badge tone={readOnly ? "warning" : "neutral"}>{readOnly ? "View only" : "Editor"}</Badge> : null}
        {share ? <Button size="sm" onClick={() => setSharing(true)}><Users size={14} /> Share</Button> : null}
        {snapshot.openConflicts.length ? <Badge tone="danger">{snapshot.openConflicts.length} conflict(s)</Badge> : null}
        {editing ? (
          <>
            <Button size="icon" aria-label="Toggle component library" aria-pressed={context.panels.library} onClick={() => toggle("library")}><PanelLeft size={14} /></Button>
            <Button size="icon" aria-label="Toggle calculator" aria-pressed={context.panels.calculator} onClick={() => toggle("calculator")}><CalculatorIcon size={14} /></Button>
            <Button size="icon" aria-label="Toggle inspector" aria-pressed={context.panels.inspector} onClick={() => toggle("inspector")}><PanelRight size={14} /></Button>
          </>
        ) : null}
        <Button size="sm" disabled={!snapshot.online} onClick={() => void engine.synchronize()}>Sync now</Button>
      </div>
      {snapshot.syncStatus === "offline" ? <p role="status" className="rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-warning">You are offline. Edits are saved on this device and {snapshot.queue.length} operation(s) will upload when the connection returns.</p> : null}
      {snapshot.syncError && snapshot.online ? <p role="alert" className="rounded-lg border border-danger/40 px-3 py-2 text-xs text-danger">{snapshot.syncError}</p> : null}
      {readOnly ? (
        <div role="status" className="flex flex-wrap items-center gap-3 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-warning">
          <Eye size={14} />
          <span className="min-w-0 flex-1">{roleSummary("VIEWER")}{snapshot.queue.length ? ` ${snapshot.queue.length} change(s) made earlier on this device cannot be uploaded.` : ""}</span>
          {snapshot.queue.length ? <Button size="sm" onClick={() => void engine.discardPending()}>Discard {snapshot.queue.length} unsent change(s)</Button> : null}
        </div>
      ) : null}
      <Notices engine={engine} snapshot={snapshot} client={client} floating={floatingNotices} />
      <nav aria-label="Workflow stages" className="flex items-center gap-1 overflow-x-auto rounded-xl border bg-surface p-1">
        <Button variant="ghost" size="icon" aria-label="Previous stage" disabled={stageIndex === 0} onClick={() => goTo(stageIndex - 1)}><ChevronLeft size={14} /></Button>
        {stageIds.map((stage, index) => (
          <button key={stage} type="button" aria-current={stage === context.stage ? "step" : undefined} onClick={() => goTo(index)} className={cn("flex-1 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs text-muted hover:text-foreground", stage === context.stage && "bg-raised text-foreground")}>
            <span className="mr-1.5 font-mono text-[10px] text-primary">{index + 1}</span>{stageLabels[stage]}
          </button>
        ))}
        <Button variant="ghost" size="icon" aria-label="Next stage" disabled={stageIndex === stageIds.length - 1} onClick={() => goTo(stageIndex + 1)}><ChevronRight size={14} /></Button>
      </nav>
      <fieldset disabled={readOnly} className="m-0 min-w-0 space-y-3 border-0 p-0">
      {snapshot.openConflicts.length && context.stage === "review" ? groupConflicts(snapshot.openConflicts).map((group) => <ConflictCard key={group.map((item) => `${item.id}:${item.workspaceVersion}`).join()} conflicts={group} client={client} currentDeviceId={currentDeviceId} document={snapshot.document} onResolved={(state) => engine.adopt(state)} onStale={() => void engine.refresh()} />) : null}
      <FilterBar engine={engine} snapshot={snapshot} />
      {dataEntry && editing && !readOnly ? <DataPanel engine={engine} snapshot={snapshot} /> : null}
      <div className={cn("grid grid-cols-[minmax(0,1fr)] items-start gap-3", showLibrary && showSide ? "xl:grid-cols-[14rem_minmax(0,1fr)_18rem] lg:grid-cols-[minmax(0,1fr)_18rem]" : showLibrary ? "lg:grid-cols-[14rem_minmax(0,1fr)]" : showSide ? "lg:grid-cols-[minmax(0,1fr)_18rem]" : context.stage === "review" ? "lg:grid-cols-[minmax(0,1fr)_26rem]" : "")}>
        {showLibrary ? <div className={cn("min-w-0", showSide && "lg:col-span-2 xl:col-span-1")}><Library engine={engine} snapshot={snapshot} /></div> : null}
        <Canvas engine={engine} snapshot={snapshot} />
        {showSide ? (
          <div className="space-y-3">
            {context.panels.inspector ? <Inspector engine={engine} snapshot={snapshot} /> : null}
            {context.panels.calculator ? <Calculator engine={engine} snapshot={snapshot} /> : null}
          </div>
        ) : null}
        {context.stage === "review" ? <Review engine={engine} snapshot={snapshot} client={client} /> : null}
      </div>
      </fieldset>
      <AddWidgetDialog engine={engine} snapshot={snapshot} />
      {share ? <ShareDialog open={sharing} onOpenChange={setSharing} client={client} workspaceId={engine.workspaceId} role={snapshot.role} onLeft={share.onLeft} /> : null}
    </div>
  );
}
