import { useEffect, useRef, useSyncExternalStore } from "react";
import type { WorkspaceEngine } from "@/engine/workspace-engine";
import { connectRealtime } from "@/lib/realtime";

export const useEngine = (engine: WorkspaceEngine) => useSyncExternalStore(engine.subscribe, engine.getSnapshot);

interface Connection {
  engine: WorkspaceEngine | null;
  deviceId: string;
  getToken: () => Promise<string | null> | string | null;
  online: boolean;
  onRemoved?: () => void;
}

export function useEngineConnection({ engine, deviceId, getToken, online, onRemoved }: Connection) {
  const removed = useRef(onRemoved);
  removed.current = onRemoved;
  useEffect(() => {
    if (!engine) return;
    engine.networkChanged();
    if (!online) return;
    const refresh = () => void engine.refresh().catch(() => undefined);
    const socket = connectRealtime(getToken, deviceId, (event, payload) => {
      if (event === "connect") {
        socket.emit("workspace:join", { workspaceId: engine.workspaceId });
        refresh();
      } else if (event === "workspace:updated" && payload.deleted && payload.workspaceId === engine.workspaceId) {
        removed.current?.();
      } else if (["state:changed", "conflict:resolved", "conflict:detected"].includes(event) && payload.workspaceId === engine.workspaceId && payload.deviceId !== deviceId) {
        refresh();
      }
    });
    const heartbeat = setInterval(refresh, 20_000);
    return () => {
      clearInterval(heartbeat);
      socket.close();
    };
  }, [engine, deviceId, getToken, online]);

  useEffect(() => {
    if (!engine) return;
    const flush = () => void engine.flush();
    const message = (event: MessageEvent) => {
      if (event.data?.type === "statesync:flush") void engine.synchronize();
    };
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", flush);
    navigator.serviceWorker?.addEventListener("message", message);
    return () => {
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", flush);
      navigator.serviceWorker?.removeEventListener("message", message);
    };
  }, [engine]);
}
