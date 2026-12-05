import { Loader2, type LucideIcon } from "lucide-react";
import type { HTMLAttributes, ReactNode } from "react";
import { Button } from "./button";
import { cn, errorMessage } from "@/lib/utils";

export const Card = ({ className, ...props }: HTMLAttributes<HTMLDivElement>) => <div className={cn("card rounded-xl border bg-surface p-4", className)} {...props} />;

const tones = { neutral: "text-muted", primary: "text-primary", success: "text-success", warning: "text-warning", danger: "text-danger" };
export type Tone = keyof typeof tones;

export const Badge = ({ tone = "neutral", children, className }: { tone?: Tone; children: ReactNode; className?: string }) => (
  <span className={cn("inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border bg-raised px-2 py-0.5 text-[11px] font-medium", tones[tone], className)}>{children}</span>
);

export const Spinner = ({ label = "Loading" }: { label?: string }) => (
  <div role="status" className="flex items-center justify-center gap-2 p-10 text-muted">
    <Loader2 size={16} className="animate-spin" /> {label}…
  </div>
);

export function EmptyState({ icon: Icon, title, description, children }: { icon: LucideIcon; title: string; description: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center rounded-xl border border-dashed p-10 text-center">
      <Icon size={22} className="mb-3 text-muted" />
      <p className="font-medium">{title}</p>
      <p className="mt-1 max-w-sm text-xs text-muted">{description}</p>
      {children ? <div className="mt-4">{children}</div> : null}
    </div>
  );
}

interface QueryLike<T> {
  data: T | undefined;
  error: unknown;
  refetch: () => unknown;
}

export function Loaded<T>({ query, children }: { query: QueryLike<T>; children: (data: T) => ReactNode }) {
  if (query.data !== undefined) return <>{children(query.data)}</>;
  if (!query.error) return <Spinner />;
  return (
    <div role="alert" className="rounded-xl border border-danger/30 p-4 text-danger">
      <p>{errorMessage(query.error)}</p>
      <Button size="sm" className="mt-3" onClick={() => void query.refetch()}>Try again</Button>
    </div>
  );
}

export const PageHeader = ({ title, description, actions }: { title: string; description: string; actions?: ReactNode }) => (
  <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
    <div>
      <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
      <p className="mt-1 text-muted">{description}</p>
    </div>
    {actions}
  </header>
);
