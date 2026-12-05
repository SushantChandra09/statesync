import { motion } from "framer-motion";
import { Check, Circle, Loader2, Play, RotateCcw, Wifi, WifiOff } from "lucide-react";
import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ConflictCard } from "@/components/conflict-card";
import { Logo } from "@/components/layout";
import { DeviceIcon, SyncBadge } from "@/components/status";
import { Button } from "@/components/ui/button";
import { Badge, Card, EmptyState } from "@/components/ui/primitives";
import { createDemoSession, demoSteps, readTimeline, setSimulatedNetwork, type DemoDevice, type DemoHost, type DemoSession, type DemoTimeline, type DeviceKey } from "@/features/demo/demo-session";
import { Editor } from "@/features/editor/editor";
import { useEngine, useEngineConnection } from "@/features/editor/use-engine";
import type { WorkspaceEngine } from "@/engine/workspace-engine";
import { apiBaseUrl, localStore } from "@/lib/store";
import { useOnline } from "@/lib/use-online";
import { cn, errorMessage, formatDateTime } from "@/lib/utils";

const host: DemoHost = { baseUrl: apiBaseUrl, store: localStore, browserOnline: () => navigator.onLine };

function Connection({ device, browserOnline }: { device: DemoDevice; browserOnline: boolean }) {
  useEngineConnection({ engine: device.engine, deviceId: device.deviceId, getToken: device.getToken, online: browserOnline && device.network.simulatedOnline });
  return null;
}

function DeviceStatus({ engine }: { engine: WorkspaceEngine }) {
  const snapshot = useEngine(engine);
  return <SyncBadge status={snapshot.syncStatus} pending={snapshot.queue.length} />;
}

function Conflicts({ device }: { device: DemoDevice & { engine: WorkspaceEngine } }) {
  const snapshot = useEngine(device.engine);
  return snapshot.openConflicts.map((conflict) => <ConflictCard key={`${conflict.id}:${conflict.workspaceVersion}`} conflict={conflict} client={device.client} document={snapshot.document} onResolved={(state) => device.engine.adopt(state)} onStale={() => void device.engine.refresh()} />);
}

function Evidence({ device }: { device: DemoDevice & { engine: WorkspaceEngine } }) {
  const snapshot = useEngine(device.engine);
  return (
    <>
      <Card>
        <h3 className="text-xs font-medium">{device.name} local queue (IndexedDB)</h3>
        {snapshot.queue.length === 0 ? <p className="mt-1 text-xs text-muted">Empty</p> : (
          <ul className="mt-2 space-y-1 font-mono text-[11px]">
            {snapshot.queue.map((operation) => <li key={operation.operationId} className="truncate">{operation.operationId.slice(0, 8)} base v{operation.baseVersion} {operation.changes.map((change) => change.path).join(", ")}</li>)}
          </ul>
        )}
        <h3 className="mt-3 text-xs font-medium">Last server results</h3>
        {snapshot.lastResults.length === 0 ? <p className="mt-1 text-xs text-muted">None yet</p> : (
          <ul className="mt-2 max-h-32 overflow-auto font-mono text-[11px]">
            {snapshot.lastResults.map((result) => <li key={result.operationId}>{result.operationId.slice(0, 8)} {result.status}{result.duplicate ? " (duplicate ignored)" : ""} → v{result.version}</li>)}
          </ul>
        )}
      </Card>
    </>
  );
}

export default function Demo() {
  const browserOnline = useOnline();
  const [session, setSession] = useState<DemoSession | null>(null);
  const [active, setActive] = useState<DeviceKey>("A");
  const [results, setResults] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [timeline, setTimeline] = useState<DemoTimeline | null>(null);
  const [, redraw] = useReducer((value: number) => value + 1, 0);
  const progress = useRef(0);
  const running = useRef(false);
  const autoplay = useRef(false);

  useEffect(() => () => {
    autoplay.current = false;
    Object.values(session?.devices ?? {}).forEach((device) => device.engine?.dispose());
  }, [session]);

  const guard = useCallback(async (task: () => Promise<void>) => {
    if (running.current) return false;
    running.current = true;
    setBusy(true);
    setFailure(null);
    try {
      await task();
      return true;
    } catch (error) {
      setFailure(errorMessage(error));
      return false;
    } finally {
      running.current = false;
      setBusy(false);
      redraw();
    }
  }, []);

  const start = () => guard(async () => {
    progress.current = 0;
    setResults([]);
    setTimeline(null);
    setActive("A");
    setSession(await createDemoSession(host));
  });

  const runNext = (target: DemoSession) => guard(async () => {
    const step = demoSteps[progress.current];
    if (!step) return;
    setActive(step.device);
    const outcome = await step.run(target, host);
    progress.current += 1;
    setResults((previous) => [...previous, outcome]);
    if (progress.current === demoSteps.length) setTimeline(await readTimeline(target));
  });

  const playAll = async (target: DemoSession) => {
    autoplay.current = true;
    redraw();
    while (autoplay.current && progress.current < demoSteps.length) {
      if (!(await runNext(target))) break;
      await new Promise((resolve) => setTimeout(resolve, 1400));
    }
    autoplay.current = false;
    redraw();
  };

  const device = session?.devices[active];
  const finished = results.length === demoSteps.length;

  return (
    <div className="mx-auto max-w-[110rem] p-4">
      <header className="mb-4 flex flex-wrap items-center gap-3">
        <Logo />
        <Badge tone="warning">Live demo · network loss is simulated, server and storage are real</Badge>
        <Button asChild variant="ghost" size="sm" className="ml-auto"><Link to="/">Exit demo</Link></Button>
      </header>
      {!session || !device ? (
        <EmptyState icon={Play} title="Experience cross-device recovery" description="Creates a temporary account with two registered devices and runs the real sync engine against the server.">
          <Button variant="primary" size="lg" disabled={busy || !browserOnline} onClick={() => void start()}>{busy ? "Preparing…" : "Start Live Demo"}</Button>
          {failure ? <p role="alert" className="mt-3 text-xs text-danger">{failure}</p> : null}
        </EmptyState>
      ) : (
        <div className="grid items-start gap-4 xl:grid-cols-[19rem_minmax(0,1fr)]">
          {Object.values(session.devices).map((entry) => <Connection key={`${entry.deviceId}:${entry.engine ? "open" : "closed"}`} device={entry} browserOnline={browserOnline} />)}
          <div className="space-y-3">
            <div className="flex gap-2">
              <Button variant="primary" size="sm" disabled={busy || finished || autoplay.current} onClick={() => void runNext(session)}>Run next step</Button>
              {autoplay.current ? <Button size="sm" onClick={() => { autoplay.current = false; redraw(); }}>Pause</Button> : <Button size="sm" disabled={busy || finished} onClick={() => void playAll(session)}><Play size={13} /> Auto play</Button>}
              <Button size="icon" aria-label="Restart demo" disabled={busy} onClick={() => { autoplay.current = false; void start(); }}><RotateCcw size={13} /></Button>
            </div>
            {failure ? <p role="alert" className="rounded-lg border border-danger/40 p-2 text-xs text-danger">{failure}</p> : null}
            <ol className="rounded-xl border bg-surface p-2" aria-label="Demo script">
              {demoSteps.map((step, index) => (
                <li key={step.title} className={cn("flex gap-2 rounded-lg p-2", index === results.length && "bg-raised")}>
                  {index < results.length ? <Check size={14} className="mt-0.5 shrink-0 text-success" /> : busy && index === results.length ? <Loader2 size={14} className="mt-0.5 shrink-0 animate-spin text-primary" /> : <Circle size={14} className="mt-0.5 shrink-0 text-muted" />}
                  <div className="min-w-0">
                    <p className={cn("text-xs", index > results.length && "text-muted")}>{index + 1}. {step.title}</p>
                    {results[index] ? <p className="mt-0.5 break-words text-[11px] text-muted">{results[index]}</p> : null}
                  </div>
                </li>
              ))}
            </ol>
            {device.engine ? <Evidence device={device as DemoDevice & { engine: WorkspaceEngine }} /> : null}
          </div>
          <div className="min-w-0 space-y-3">
            <div className="flex flex-wrap items-center gap-2 rounded-xl border bg-surface p-2" role="tablist" aria-label="Device switcher">
              {Object.values(session.devices).map((entry) => (
                <button key={entry.key} type="button" role="tab" aria-selected={active === entry.key} onClick={() => setActive(entry.key)} className={cn("flex items-center gap-2 rounded-lg px-3 py-2", active === entry.key ? "bg-raised" : "text-muted")}>
                  <DeviceIcon type={entry.key === "A" ? "laptop" : "tablet"} /> {entry.name}
                  {entry.engine ? <DeviceStatus engine={entry.engine} /> : <Badge>Not opened</Badge>}
                </button>
              ))}
              <Button size="sm" className="ml-auto" disabled={!device.engine} onClick={() => { setSimulatedNetwork(device, !device.network.simulatedOnline); redraw(); }}>
                {device.network.simulatedOnline ? <><WifiOff size={13} /> Simulate disconnect</> : <><Wifi size={13} /> Simulate reconnect</>}
              </Button>
            </div>
            {!browserOnline ? <p role="status" className="text-xs text-warning">Your browser is genuinely offline. Both devices queue changes locally.</p> : null}
            {device.engine ? <Conflicts key={`conflicts:${device.engine.key}`} device={device as DemoDevice & { engine: WorkspaceEngine }} /> : null}
            {timeline ? (
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
                <Card>
                  <h2 className="mb-3 font-medium">Recovery timeline</h2>
                  <ol className="space-y-2 border-l pl-4">
                    {timeline.activity.map((entry) => <li key={entry.id} className="text-xs"><span className="mr-2 font-mono text-muted">{formatDateTime(entry.createdAt)}</span>{entry.message}</li>)}
                  </ol>
                </Card>
              </motion.div>
            ) : null}
            {device.engine ? <Editor key={device.engine.key} engine={device.engine} client={device.client} /> : <EmptyState icon={Play} title={`${device.name} has not opened the workspace`} description="Run the next step to continue." />}
          </div>
        </div>
      )}
    </div>
  );
}
