import { createSampleDocument, diffDocuments, formatSlot, globalRegions, mergeOperation, type Filters } from "@statesync/shared";
import { motion } from "framer-motion";
import { ArrowRight, Database, GitMerge, Laptop, Layers, Radio, RotateCcw, ShieldCheck, Tablet, WifiOff } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { Logo } from "@/components/layout";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/field";
import { Badge, Card } from "@/components/ui/primitives";
import { useAuth } from "@/lib/auth";

const base = createSampleDocument("Sales analytics");

interface Edit {
  title: string;
  region: Filters["region"];
}
const initial: Edit = { title: base.data.widgets["region-bar"]!.title, region: base.data.filters.region };

function operationFor(edit: Edit) {
  const next = structuredClone(base);
  next.data.widgets["region-bar"]!.title = edit.title;
  next.data.filters.region = edit.region;
  return { operationId: "00000000-0000-4000-8000-000000000000", baseVersion: 1, createdAt: new Date(0).toISOString(), changes: diffDocuments(base, next) };
}

function Playground() {
  const [laptop, setLaptop] = useState<Edit>({ title: "European profit", region: "Europe" });
  const [tablet, setTablet] = useState<Edit>(initial);
  const first = mergeOperation(base, {}, 1, operationFor(tablet), "tablet");
  const second = mergeOperation(first.document, first.fieldVersions, first.version, operationFor(laptop), "laptop");
  const devices = [
    { name: "Laptop A (was offline)", icon: Laptop, value: laptop, set: setLaptop },
    { name: "Tablet B (synced first)", icon: Tablet, value: tablet, set: setTablet },
  ];
  return (
    <div className="grid gap-3 lg:grid-cols-3">
      {devices.map(({ name, icon: Icon, value, set }) => (
        <Card key={name} className="space-y-3">
          <p className="flex items-center gap-2 font-medium"><Icon size={15} /> {name}</p>
          <Field label="Chart title"><Input value={value.title} maxLength={60} onChange={(event) => set({ ...value, title: event.target.value })} /></Field>
          <Field label="Region filter"><Select value={value.region} options={globalRegions} onValueChange={(region) => set({ ...value, region })} /></Field>
        </Card>
      ))}
      <Card className="space-y-2 border-primary/40" >
        <p className="font-medium">Merged result</p>
        <p className="text-xs">Title: <span className="font-mono">{second.document.data.widgets["region-bar"]!.title}</span></p>
        <p className="text-xs">Region: <span className="font-mono">{second.document.data.filters.region}</span></p>
        {second.conflicts.length === 0 ? <Badge tone="success">No conflicts</Badge> : second.conflicts.map((conflict) => (
          <p key={conflict.path} className="rounded-lg border border-danger/30 p-2 text-xs text-danger">Conflict on <span className="font-mono">{conflict.path}</span>: kept “{formatSlot(conflict.remote)}”, preserved “{formatSlot(conflict.local)}” for you to decide.</p>
        ))}
        <p className="text-[11px] text-muted">Computed in your browser by the same merge function the server runs.</p>
      </Card>
    </div>
  );
}

const features = [
  { icon: Layers, title: "Operational context, not just files", text: "Stage, selection, scroll, open panels, half-filled dialogs, unsaved notes and calculations." },
  { icon: WifiOff, title: "Offline first", text: "Every edit lands in IndexedDB before anything touches the network." },
  { icon: GitMerge, title: "Field-level conflicts", text: "Independent edits merge. Competing edits are both preserved until you choose." },
  { icon: RotateCcw, title: "Honest recovery", text: "A confidence score and a list of what could not be reconstructed." },
];

const steps = [
  ["Capture", "Edits become field-level operations carrying their base version."],
  ["Persist", "Operations and editor context are written to IndexedDB, then queued."],
  ["Synchronize", "The server locks the workspace, deduplicates by operation ID and merges."],
  ["Reconstruct", "Another device validates, migrates and rebuilds your working context."],
];

const capabilities = [
  { icon: Database, text: "PostgreSQL snapshots, incremental operations and per-device sync cursors" },
  { icon: Radio, text: "Socket.IO updates with authenticated, validated events" },
  { icon: ShieldCheck, text: "Verified JWTs, ownership checks and revocable devices" },
];

export default function Landing() {
  const authenticated = useAuth((state) => state.status === "authenticated");
  return (
    <div className="mx-auto max-w-6xl px-4">
      <header className="flex items-center justify-between py-5">
        <Logo />
        <nav className="flex gap-2">
          {authenticated ? <Button asChild size="sm"><Link to="/app">Open app</Link></Button> : (
            <>
              <Button asChild variant="ghost" size="sm"><Link to="/login">Sign in</Link></Button>
              <Button asChild size="sm"><Link to="/register">Register</Link></Button>
            </>
          )}
        </nav>
      </header>
      <motion.section initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="py-20 text-center">
        <Badge tone="primary">Websites that resume themselves</Badge>
        <h1 className="mx-auto mt-5 max-w-3xl text-4xl font-semibold tracking-tight md:text-6xl">Your work never loses its place.</h1>
        <p className="mx-auto mt-5 max-w-xl text-base text-muted">StateSync reconstructs your entire working context across devices, interruptions and offline sessions.</p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <Button asChild variant="primary" size="lg"><Link to="/demo">Start Live Demo <ArrowRight size={15} /></Link></Button>
          <Button asChild size="lg"><Link to={authenticated ? "/app" : "/register"}>Create a workspace</Link></Button>
        </div>
      </motion.section>

      <section aria-labelledby="recovery" className="rounded-2xl border bg-surface p-6">
        <h2 id="recovery" className="sr-only">Cross-device recovery</h2>
        <div className="grid items-center gap-4 md:grid-cols-[1fr_auto_1fr]">
          <Card className="bg-background">
            <p className="flex items-center gap-2 font-medium"><Laptop size={16} /> Laptop A</p>
            <p className="mt-2 text-xs text-muted">Configuring “Profit by region”, Europe filter, 3 changes queued.</p>
            <Badge tone="warning" className="mt-3"><WifiOff size={11} /> Connection lost</Badge>
          </Card>
          <motion.div animate={{ x: [0, 6, 0] }} transition={{ repeat: Infinity, duration: 2.4 }} className="mx-auto text-primary"><ArrowRight /></motion.div>
          <Card className="border-primary/40 bg-background">
            <p className="flex items-center gap-2 font-medium"><Tablet size={16} /> Tablet B</p>
            <p className="mt-2 text-xs">“You were editing this dashboard. Your last workflow stage was chart configuration. Continue where you left off.”</p>
            <p className="mt-2 text-[11px] text-muted">Changes still on Laptop A are reported as missing until it reconnects.</p>
          </Card>
        </div>
      </section>

      <section className="py-16">
        <h2 className="text-xl font-semibold">Try the merge engine</h2>
        <p className="mb-5 mt-1 text-muted">Edit either device. Different fields merge; the same field conflicts.</p>
        <Playground />
      </section>

      <section className="grid gap-3 pb-16 sm:grid-cols-2 lg:grid-cols-4">
        {features.map(({ icon: Icon, title, text }) => (
          <Card key={title}><Icon size={18} className="text-primary" /><h3 className="mt-3 font-medium">{title}</h3><p className="mt-1 text-xs leading-relaxed text-muted">{text}</p></Card>
        ))}
      </section>

      <section className="pb-16">
        <h2 className="mb-5 text-xl font-semibold">How it works: offline-first by construction</h2>
        <ol className="grid gap-px overflow-hidden rounded-xl border bg-border md:grid-cols-4">
          {steps.map(([title, text], index) => (
            <li key={title} className="bg-surface p-4"><span className="font-mono text-xs text-primary">0{index + 1}</span><h3 className="mt-2 font-medium">{title}</h3><p className="mt-1 text-xs text-muted">{text}</p></li>
          ))}
        </ol>
      </section>

      <section className="pb-16">
        <h2 className="mb-4 text-xl font-semibold">Technical capabilities</h2>
        <ul className="space-y-3">
          {capabilities.map(({ icon: Icon, text }) => <li key={text} className="flex items-center gap-3 text-muted"><Icon size={16} className="text-success" /> {text}</li>)}
        </ul>
      </section>

      <footer className="flex flex-wrap items-center justify-between gap-4 border-t py-8">
        <p className="text-muted">Ready to stop losing your place?</p>
        <Button asChild variant="primary"><Link to={authenticated ? "/app" : "/register"}>Create a workspace</Link></Button>
      </footer>
    </div>
  );
}
