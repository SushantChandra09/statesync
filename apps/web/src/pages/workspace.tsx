import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { Spinner } from "@/components/ui/primitives";
import { WorkspaceEngine } from "@/engine/workspace-engine";
import { Editor } from "@/features/editor/editor";
import { useEngine, useEngineConnection } from "@/features/editor/use-engine";
import { usePageScroll } from "@/features/editor/use-page-scroll";
import { api, authToken, useAuth } from "@/lib/auth";
import { activeEngines, requestBackgroundSync } from "@/lib/offline";
import { guardSession } from "@/lib/session-guard";
import { localStore } from "@/lib/store";
import { useOnline } from "@/lib/use-online";

function ActiveWorkspace({ engine, onLeft }: { engine: WorkspaceEngine; onLeft: () => void }) {
  const snapshot = useEngine(engine);
  usePageScroll(engine, snapshot.ready, snapshot.recovery?.session.id);
  const currentDeviceId = useAuth((auth) => auth.session?.deviceId);
  return <Editor engine={engine} client={api} floatingNotices dataEntry share={{ onLeft }} currentDeviceId={currentDeviceId} />;
}

export default function WorkspacePage() {
  const { workspaceId = "" } = useParams();
  const session = useAuth((state) => state.session);
  const online = useOnline();
  const [engine, setEngine] = useState<WorkspaceEngine | null>(null);
  const userId = session?.user.id ?? "";
  const location = useLocation();
  const navigate = useNavigate();
  const resume = (location.state as { resume?: string } | null)?.resume;

  useEffect(() => {
    const guard = guardSession(`${userId}:${workspaceId}`, localStore);
    const next = new WorkspaceEngine({ scope: userId, workspaceId, store: localStore, transport: api, isOnline: () => navigator.onLine, onQueuedOffline: requestBackgroundSync, interrupted: () => guard.interrupted });
    activeEngines.add(workspaceId);
    setEngine(next);
    void next.load().then(async () => {
      if (!resume || !navigator.onLine) return;
      await next.resumeFrom(resume).catch(() => undefined);
      navigate(location.pathname, { replace: true, state: null });
    });
    return () => {
      activeEngines.delete(workspaceId);
      next.dispose();
      guard.release();
    };
  }, [userId, workspaceId]);


  const queryClient = useQueryClient();
  const leave = () => {
    void queryClient.invalidateQueries();
    navigate("/app");
  };

  useEngineConnection({ engine, deviceId: session?.deviceId ?? "", getToken: authToken, online, onRemoved: leave });

  return engine && engine.workspaceId === workspaceId ? <ActiveWorkspace key={workspaceId} engine={engine} onLeft={leave} /> : <Spinner />;
}
