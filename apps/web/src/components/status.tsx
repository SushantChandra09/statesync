import type { ConflictDto, DeviceDto } from "@statesync/shared";
import { AlertTriangle, Check, CloudOff, CloudUpload, Laptop, Monitor, RefreshCw, Smartphone, Tablet } from "lucide-react";
import type { SyncStatus } from "@/engine/workspace-engine";
import { Badge } from "./ui/primitives";

const presentation = {
  synced: { tone: "success", icon: Check, label: "Synced" },
  pending: { tone: "warning", icon: CloudUpload, label: "Pending" },
  syncing: { tone: "primary", icon: RefreshCw, label: "Syncing" },
  offline: { tone: "warning", icon: CloudOff, label: "Offline" },
  error: { tone: "danger", icon: AlertTriangle, label: "Sync problem" },
} as const;

export function SyncBadge({ status, pending }: { status: SyncStatus; pending: number }) {
  const { tone, icon: Icon, label } = presentation[status];
  return (
    <Badge tone={tone}>
      <Icon size={12} className={status === "syncing" ? "animate-spin" : undefined} />
      {label}
      {pending ? ` · ${pending} queued` : ""}
    </Badge>
  );
}

const deviceIcons = { laptop: Laptop, tablet: Tablet, phone: Smartphone, desktop: Monitor };

export function DeviceIcon({ type, size = 16 }: { type: DeviceDto["type"]; size?: number }) {
  const Icon = deviceIcons[type] ?? Monitor;
  return <Icon size={size} className="shrink-0 text-muted" />;
}

export const conflictTone = (status: ConflictDto["status"]) => (status === "OPEN" ? "danger" : "success");
