import type { ConflictDto, Slot } from "@statesync/shared";

export interface DeviceOption {
  key: string;
  conflictId: string;
  choice: "local" | "remote";
  label: string;
  note: string;
  slot: Slot;
}

export function groupConflicts(conflicts: ConflictDto[]): ConflictDto[][] {
  const groups = new Map<string, ConflictDto[]>();
  for (const conflict of conflicts) {
    const key = conflict.status === "OPEN" ? `${conflict.workspaceId}:${conflict.path}` : conflict.id;
    groups.set(key, [...(groups.get(key) ?? []), conflict]);
  }
  return [...groups.values()].map((group) => [...group].sort((a, b) => a.createdAt.localeCompare(b.createdAt)));
}

export function deviceOptions(conflicts: ConflictDto[], currentDeviceId?: string | null): DeviceOption[] {
  const first = conflicts[0];
  if (!first) return [];
  const saved = { key: "saved", conflictId: first.id, choice: "remote" as const, device: first.latestDevice ?? first.remoteDevice, deviceId: first.latestDeviceId ?? null, note: "Saved on the server now", slot: first.latest };
  const waiting = conflicts.map((conflict) => ({ key: conflict.id, conflictId: conflict.id, choice: "local" as const, device: conflict.localDevice, deviceId: conflict.localDeviceId ?? conflict.id, note: "Waiting for your decision", slot: conflict.local }));
  const all = [saved, ...waiting];
  return all.map(({ device, deviceId, ...option }) => {
    const namesakes = [...new Set(all.filter((other) => other.device === device).map((other) => other.deviceId))];
    const numbered = namesakes.length > 1 ? `${device} #${namesakes.indexOf(deviceId) + 1}` : device;
    const mine = currentDeviceId && deviceId === currentDeviceId ? `${numbered} (this device)` : numbered;
    const repeated = option.choice === "remote" && waiting.some((other) => other.deviceId === deviceId);
    return { ...option, label: repeated ? `${mine}, saved copy` : mine };
  });
}
