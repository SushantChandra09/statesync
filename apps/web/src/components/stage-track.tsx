import { stageIds, stageLabels, type StageId } from "@statesync/shared";
import { cn } from "@/lib/utils";

export function StageTrack({ stage }: { stage: StageId }) {
  const current = stageIds.indexOf(stage);
  return (
    <div>
      <p className="text-sm text-foreground">
        <span className="text-muted">You were at step {current + 1} of {stageIds.length}: </span>
        <strong className="font-semibold">{stageLabels[stage]}</strong>
      </p>
      <ol className="mt-2 flex gap-1.5" aria-hidden="true">
        {stageIds.map((id, index) => (
          <li key={id} title={stageLabels[id]} className={cn("h-2 flex-1 rounded-full", index < current ? "bg-primary/45" : index === current ? "bg-primary" : "bg-border")} />
        ))}
      </ol>
    </div>
  );
}
