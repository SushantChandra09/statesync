import { accents, channels, chartTypes, dimensions, evaluateExpression, metrics, globalRegions, indiaRegions, periods, type Widget } from "@statesync/shared";
import { Plus, Search } from "lucide-react";
import { useLayoutEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { Card } from "@/components/ui/primitives";
import type { EngineSnapshot, WorkspaceEngine } from "@/engine/workspace-engine";
import { cn } from "@/lib/utils";
import { addWidget, editDocument, updateWidget } from "./actions";

interface PanelProps {
  engine: WorkspaceEngine;
  snapshot: EngineSnapshot;
}

export function Library({ engine, snapshot }: PanelProps) {
  const { document, context } = snapshot;
  const matches = document.data.widgetOrder.filter((id) => document.data.widgets[id]?.title.toLowerCase().includes(context.librarySearch.toLowerCase()));
  return (
    <Card className="space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="font-medium">Components</h2>
        <Button size="sm" onClick={() => engine.updateContext({ panels: { ...context.panels, dialog: "add-widget" }, lastAction: "Started adding a widget" })}><Plus size={13} /> Add</Button>
      </div>
      <div className="relative">
        <Search size={13} className="absolute left-3 top-3 text-muted" />
        <Input aria-label="Search components" className="pl-8" placeholder="Search components" value={context.librarySearch} onChange={(event) => engine.updateContext({ librarySearch: event.target.value })} />
      </div>
      <ul className="max-h-64 space-y-1 overflow-y-auto">
        {matches.map((id) => (
          <li key={id}>
            <button type="button" className={cn("flex w-full justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-xs hover:bg-raised", context.selectedWidgetIds.includes(id) && "bg-raised text-primary")} onClick={() => engine.updateContext({ selectedWidgetIds: [id], stage: "configuration", panels: { ...context.panels, inspector: true }, lastAction: `Selected “${document.data.widgets[id]?.title}”` })}>
              <span className="truncate">{document.data.widgets[id]?.title}</span>
              <span className="text-muted">{document.data.widgets[id]?.type}</span>
            </button>
          </li>
        ))}
        {matches.length === 0 ? <li className="py-3 text-center text-xs text-muted">No components match</li> : null}
      </ul>
    </Card>
  );
}

export function AddWidgetDialog({ engine, snapshot }: PanelProps) {
  const { context } = snapshot;
  const close = () => engine.updateContext({ panels: { ...context.panels, dialog: "none" } });
  return (
    <Dialog open={context.panels.dialog === "add-widget"} onOpenChange={(open) => (open ? undefined : close())} title="Add widget" description="This dialog and what you type in it are part of your restorable session.">
      <form className="space-y-3" onSubmit={(event) => { event.preventDefault(); addWidget(engine, context.dialogDraft.title, context.dialogDraft.type); }}>
        <Field label="Title"><Input value={context.dialogDraft.title} maxLength={160} onChange={(event) => engine.updateContext({ dialogDraft: { ...context.dialogDraft, title: event.target.value } })} /></Field>
        <Field label="Chart type"><Select value={context.dialogDraft.type} options={chartTypes} onValueChange={(type) => engine.updateContext({ dialogDraft: { ...context.dialogDraft, type } })} /></Field>
        <div className="flex justify-end"><Button type="submit" variant="primary">Add widget</Button></div>
      </form>
    </Dialog>
  );
}

export function FilterBar({ engine, snapshot }: PanelProps) {
  const { filters } = snapshot.document.data;
  const set = <K extends keyof typeof filters>(key: K, value: (typeof filters)[K]) => editDocument(engine, `Set ${key} filter to ${value}`, (draft) => void (draft.data.filters[key] = value));
  return (
    <div className={cn("grid gap-3 rounded-xl border bg-surface p-3 sm:grid-cols-3", snapshot.context.stage === "filters" && "border-primary/60")}>
      <Field label="Region"><Select aria-label="Region filter" value={filters.region} options={snapshot.document.data.market === "india" ? indiaRegions : globalRegions} onValueChange={(value) => set("region", value)} /></Field>
      <Field label="Channel"><Select aria-label="Channel filter" value={filters.channel} options={channels} onValueChange={(value) => set("channel", value)} /></Field>
      <Field label="Period"><Select aria-label="Period filter" value={filters.period} options={periods} labels={{ "3m": "Last 3 months", "6m": "Last 6 months", "12m": "Last 12 months" }} onValueChange={(value) => set("period", value)} /></Field>
    </div>
  );
}

function Configuration({ engine, widget }: { engine: WorkspaceEngine; widget: Widget }) {
  const set = <K extends keyof Widget>(key: K, value: Widget[K]) => updateWidget(engine, widget.id, key, value);
  return (
    <div className="space-y-3">
      <Field label="Widget title"><Input value={widget.title} maxLength={160} onChange={(event) => set("title", event.target.value)} /></Field>
      <Field label="Chart type"><Select value={widget.type} options={chartTypes} onValueChange={(value) => set("type", value)} /></Field>
      <Field label="Metric"><Select value={widget.metric} options={metrics} onValueChange={(value) => set("metric", value)} /></Field>
      <Field label="Group by"><Select value={widget.groupBy} options={dimensions} onValueChange={(value) => set("groupBy", value)} /></Field>
      <Field label="Accent"><Select value={widget.accent} options={accents} onValueChange={(value) => set("accent", value)} /></Field>
      <Field label="Target (KPI)"><Input type="number" min={0} max={1000000000} value={widget.target} onChange={(event) => set("target", Number(event.target.value) || 0)} /></Field>
      <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={widget.wide} onChange={(event) => set("wide", event.target.checked)} /> Full width</label>
    </div>
  );
}

export function Inspector({ engine, snapshot }: PanelProps) {
  const { document, context } = snapshot;
  const widget = document.data.widgets[context.selectedWidgetIds[0] ?? ""];
  const body = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (body.current) body.current.scrollTop = engine.getSnapshot().context.scroll.inspector;
  }, [engine, context.activeTab, snapshot.recovery]);
  return (
    <Card className="space-y-3">
      <div className="flex gap-1 rounded-lg bg-background p-1" role="tablist">
        {(["data", "display", "notes"] as const).map((tab) => (
          <button key={tab} type="button" role="tab" aria-selected={context.activeTab === tab} className={cn("flex-1 rounded-md py-1 text-xs capitalize text-muted", context.activeTab === tab && "bg-raised text-foreground")} onClick={() => engine.updateContext({ activeTab: tab })}>
            {tab === "data" ? "Configure" : tab === "display" ? "Dashboard" : "Notes"}
          </button>
        ))}
      </div>
      <div ref={body} className="max-h-[calc(100vh-21rem)] overflow-y-auto pr-1" onScroll={(event) => engine.updateContext({ scroll: { ...engine.getSnapshot().context.scroll, inspector: Math.round(event.currentTarget.scrollTop) } })}>
        {context.activeTab === "data" ? (
          widget ? <Configuration engine={engine} widget={widget} /> : <p className="py-6 text-center text-xs text-muted">Select a widget to configure it.</p>
        ) : context.activeTab === "display" ? (
          <div className="space-y-3">
            <Field label="Dashboard title"><Input value={document.data.title} maxLength={160} onChange={(event) => editDocument(engine, "Renamed dashboard", (draft) => void (draft.data.title = event.target.value))} /></Field>
            <Field label="Description"><Textarea value={document.data.description} maxLength={600} onChange={(event) => editDocument(engine, "Edited description", (draft) => void (draft.data.description = event.target.value))} /></Field>
          </div>
        ) : (
          <Field label="Unsaved notes"><Textarea className="min-h-48" value={document.drafts.notes} maxLength={8000} placeholder="Thoughts that are not part of a saved version yet" onChange={(event) => editDocument(engine, "Wrote notes", (draft) => void (draft.drafts.notes = event.target.value))} /></Field>
        )}
      </div>
    </Card>
  );
}

export function Calculator({ engine, snapshot }: PanelProps) {
  const { drafts } = snapshot.document;
  const result = evaluateExpression(drafts.calculatorExpression);
  return (
    <Card className="space-y-3">
      <h2 className="font-medium">Temporary calculation</h2>
      <Input aria-label="Calculation label" placeholder="Label, e.g. Q4 gap" value={drafts.calculatorLabel} maxLength={160} onChange={(event) => editDocument(engine, "Labelled calculation", (draft) => void (draft.drafts.calculatorLabel = event.target.value))} />
      <Input aria-label="Calculation expression" className="font-mono" placeholder="(940000 - 812500) / 3" value={drafts.calculatorExpression} maxLength={300} onChange={(event) => editDocument(engine, "Edited calculation", (draft) => void (draft.drafts.calculatorExpression = event.target.value))} />
      <p className="font-mono text-lg" data-testid="calculation-result">{drafts.calculatorExpression ? (result === null ? <span className="text-xs text-warning">Incomplete expression</span> : `= ${result.toLocaleString(undefined, { maximumFractionDigits: 4 })}`) : <span className="text-xs text-muted">Results appear here</span>}</p>
    </Card>
  );
}
