import { io, type Socket } from "socket.io-client";
import { apiBaseUrl } from "./store";

export const realtimeEvents = ["workspace:updated", "state:changed", "sync:started", "sync:completed", "sync:failed", "conflict:detected", "conflict:resolved", "device:connected", "device:disconnected"] as const;

export type RealtimeEvent = (typeof realtimeEvents)[number] | "connect";
export interface RealtimePayload {
  workspaceId?: string;
  deviceId?: string;
  deleted?: boolean;
}

export function connectRealtime(getToken: () => Promise<string | null> | string | null, deviceId: string, onEvent: (event: RealtimeEvent, payload: RealtimePayload) => void): Socket {
  const socket = io(apiBaseUrl || window.location.origin, {
    auth: (send) => void Promise.resolve(getToken()).then((token) => send({ token, deviceId })),
    reconnectionDelayMax: 10_000,
  });
  socket.on("connect", () => onEvent("connect", {}));
  for (const event of realtimeEvents) socket.on(event, (payload: RealtimePayload) => onEvent(event, payload ?? {}));
  return socket;
}
