import { motion } from "framer-motion";
import { ArrowDown, ArrowUp, GripVertical, LayoutGrid, Plus, Trash2 } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Confirm } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/primitives";
import type { EngineSnapshot, WorkspaceEngine } from "@/engine/workspace-engine";
import { cn } from "@/lib/utils";
import { moveWidget, removeWidget } from "./actions";
import { WidgetView } from "./widget-view";

export function Canvas({ engine, snapshot }: { engine: WorkspaceEngine; snapshot: EngineSnapshot }) {
  const { document, context } = snapshot;
  const readOnly = context.stage === "preview" || context.stage === "review";
  const container = useRef<HTMLDivElement>(null);
  const [dragged, setDragged] = useState<string | null>(null);
  const restoreKey = `${snapshot.recovery?.session.id ?? ""}:${context.stage}`;

  useLayoutEffect(() => {
    const frame = requestAnimationFrame(() => {
      if (container.current) container.current.scrollTop = engine.getSnapshot().context.scroll.canvas;
    });
    return () => cancelAnimationFrame(frame);
  }, [engine, restoreKey]);

  const select = (id: string, additive: boolean) => {
    if (readOnly) return;
    const current = context.selectedWidgetIds;
    const selectedWidgetIds = additive ? (current.includes(id) ? current.filter((entry) => entry !== id) : [...current, id]) : [id];
    engine.updateContext({ selectedWidgetIds, lastAction: `Selected “${document.data.widgets[id]?.title}”`, stage: context.stage === "overview" ? "selection" : context.stage });
  };

  return (
    <div
      ref={container}
      data-testid="canvas"
      className="h-[calc(100vh-15rem)] min-h-96 overflow-y-auto rounded-xl border bg-background p-3"
      onScroll={(event) => {
        const canvas = Math.round(event.currentTarget.scrollTop);
        if (Math.abs(canvas - engine.getSnapshot().context.scroll.canvas) > 4) engine.updateContext({ scroll: { ...engine.getSnapshot().context.scroll, canvas } });
      }}
    >
      {document.data.widgetOrder.length === 0 ? (
        <EmptyState icon={LayoutGrid} title="This dashboard is empty" description="Add a widget to start building.">
          <Button variant="primary" onClick={() => engine.updateContext({ panels: { ...context.panels, dialog: "add-widget" } })}><Plus size={14} /> Add widget</Button>
        </EmptyState>
      ) : (
        <div className="grid grid-cols-1 gap-3 2xl:grid-cols-2">
          {document.data.widgetOrder.map((id, index) => {
            const widget = document.data.widgets[id];
            if (!widget) return null;
            const selected = !readOnly && context.selectedWidgetIds.includes(id);
            return (
              <motion.article
                layout="position"
                key={id}
                data-testid={`widget-${id}`}
                className={cn("rounded-xl border bg-surface p-3", widget.wide && "2xl:col-span-2", selected && "border-primary ring-1 ring-primary")}
                onDragOver={(event: React.DragEvent) => event.preventDefault()}
                onDrop={() => {
                  if (dragged && dragged !== id) moveWidget(engine, dragged, index);
                  setDragged(null);
                }}
              >
                <div className="mb-2 flex items-center gap-1">
                  {readOnly ? null : (
                    <span draggable onDragStart={() => setDragged(id)} className="cursor-grab text-muted" title="Drag to reorder"><GripVertical size={14} /></span>
                  )}
                  <button type="button" className="min-w-0 flex-1 truncate text-left font-medium disabled:cursor-default" disabled={readOnly} aria-pressed={selected} onClick={(event) => select(id, event.metaKey || event.ctrlKey || event.shiftKey)}>
                    {widget.title || "Untitled widget"}
                  </button>
                  {readOnly ? null : (
                    <>
                      <Button variant="ghost" size="icon" aria-label={`Move ${widget.title} up`} disabled={index === 0} onClick={() => moveWidget(engine, id, index - 1)}><ArrowUp size={13} /></Button>
                      <Button variant="ghost" size="icon" aria-label={`Move ${widget.title} down`} disabled={index === document.data.widgetOrder.length - 1} onClick={() => moveWidget(engine, id, index + 1)}><ArrowDown size={13} /></Button>
                      <Confirm title="Remove widget?" description={`“${widget.title}” will be removed from this dashboard.`} confirmLabel="Remove" onConfirm={() => removeWidget(engine, id)} trigger={(open) => <Button variant="ghost" size="icon" aria-label={`Remove ${widget.title}`} onClick={open}><Trash2 size={13} /></Button>} />
                    </>
                  )}
                </div>
                <div onClick={() => select(id, false)}>
                  <WidgetView widget={widget} filters={document.data.filters} market={document.data.market} entries={document.data.entries} />
                </div>
              </motion.article>
            );
          })}
        </div>
      )}
    </div>
  );
}
