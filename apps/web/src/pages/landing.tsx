import { createSampleDocument, diffDocuments, formatSlot, globalRegions, mergeOperation, type Filters } from "@statesync/shared";
import { motion } from "framer-motion";
import { ArrowRight, Database, GitMerge, Laptop, Layers, Radio, RotateCcw, ShieldCheck, Tablet, WifiOff } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { Logo } from "@/components/layout";
import { StageTrack } from "@/components/stage-track";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/field";
import { Badge, Card } from "@/components/ui/primitives";
import { chapters } from "@/features/demo/demo-guide";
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
  { icon: Layers, title: "More than saved files", text: "Your step, selection, scroll, open panels, half-filled dialogs, notes and calculations." },
  { icon: WifiOff, title: "Works offline", text: "Every edit is saved on your device first, then sent when you are connected." },
  { icon: GitMerge, title: "Nothing silently overwritten", text: "Separate edits combine. Competing edits are both kept until you choose." },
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
      <motion.section initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="grid items-center gap-10 py-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)] lg:py-20">
        <div>
          <h1 className="text-balance text-4xl font-semibold leading-[1.08] tracking-tight md:text-6xl">Your work never loses its place.</h1>
          <p className="mt-5 max-w-xl text-lg leading-relaxed text-foreground/85">Switch devices, lose the internet or have your browser close. StateSync brings back your dashboard, your step and your unfinished changes.</p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Button asChild variant="primary" size="lg" className="h-14 px-8 text-base"><Link to="/demo">Start Live Demo <ArrowRight size={17} /></Link></Button>
            <Button asChild size="lg" className="h-14 px-6 text-base"><Link to={authenticated ? "/app" : "/register"}>Create a workspace</Link></Button>
          </div>
          <p className="mt-3 text-sm text-muted">The demo needs no account.</p>
          <a href="/shop-demo/" className="mt-6 flex max-w-xl items-center justify-between gap-4 rounded-xl border border-primary/40 bg-surface p-4 transition-colors hover:border-primary">
            <span>
              <span className="block text-base font-medium">See it on an ordinary website</span>
              <span className="mt-1 block text-sm text-muted">A demo shop with one line of code added. Fill in the form, scan the code and carry on from your phone.</span>
            </span>
            <ArrowRight size={18} className="shrink-0 text-primary" />
          </a>
        </div>
        <figure className="rounded-2xl border-2 border-primary/60 bg-surface p-5 shadow-2xl shadow-black/50">
          <p className="flex items-center gap-2 text-sm text-warning"><WifiOff size={15} /> Laptop A lost its connection</p>
          <div className="mt-4 border-t pt-4">
            <p className="flex items-center gap-2 text-lg font-semibold"><Tablet size={18} className="text-primary" /> Welcome back on Tablet B</p>
            <p className="mb-4 mt-1 text-sm text-foreground/85">You were editing “Profit by zone” with the South India filter.</p>
            <StageTrack stage="configuration" />
          </div>
          <figcaption className="mt-4 text-sm text-muted">Example. Changes that never left Laptop A arrive when it reconnects.</figcaption>
        </figure>
      </motion.section>

      <section aria-labelledby="walkthrough" className="pb-4">
        <h2 id="walkthrough" className="text-2xl font-semibold tracking-tight">What you will see in the demo</h2>
        <ol className="mt-5 grid gap-px overflow-hidden rounded-xl border bg-border md:grid-cols-4">
          {chapters.map(({ icon: Icon, title, text }, index) => (
            <li key={title} className="bg-surface p-5">
              <p className="flex items-center justify-between text-primary"><Icon size={20} /><span className="text-sm font-semibold">{index + 1}</span></p>
              <h3 className="mt-3 text-base font-medium">{title}</h3>
              <p className="mt-1 text-sm leading-relaxed text-muted">{text}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="py-16">
        <h2 className="text-2xl font-semibold tracking-tight">Try it: two devices edit the same dashboard</h2>
        <p className="mb-5 mt-2 text-base text-muted">Change either side. Different edits combine. If both change the same thing, you decide.</p>
        <Playground />
      </section>

      <section aria-labelledby="anywhere" className="mb-16 grid items-center gap-6 rounded-xl border bg-surface p-6 md:grid-cols-[minmax(0,1fr)_auto]">
        <div>
          <h2 id="anywhere" className="text-2xl font-semibold tracking-tight">It works on other websites too</h2>
          <p className="mt-2 max-w-2xl text-base leading-relaxed text-muted">Add one line of code to any site and its visitors can carry on from another device. Fill in the demo shop, scan the code with your phone and the form is already filled in. Passwords and card numbers are never saved.</p>
        </div>
        <Button asChild variant="primary" size="lg"><a href="/shop-demo/">Open the demo shop <ArrowRight size={17} /></a></Button>
      </section>

      <section className="grid gap-3 pb-16 sm:grid-cols-2 lg:grid-cols-4">
        {features.map(({ icon: Icon, title, text }) => (
          <Card key={title} className="p-5"><Icon size={20} className="text-primary" /><h3 className="mt-3 text-base font-medium">{title}</h3><p className="mt-1 text-sm leading-relaxed text-muted">{text}</p></Card>
        ))}
      </section>

      <section className="pb-16">
        <h2 className="mb-5 text-2xl font-semibold tracking-tight">How it works</h2>
        <ol className="grid gap-px overflow-hidden rounded-xl border bg-border md:grid-cols-4">
          {steps.map(([title, text], index) => (
            <li key={title} className="bg-surface p-5"><span className="text-sm font-semibold text-primary">{index + 1}</span><h3 className="mt-2 text-base font-medium">{title}</h3><p className="mt-1 text-sm leading-relaxed text-muted">{text}</p></li>
          ))}
        </ol>
      </section>

      <section className="pb-16">
        <h2 className="mb-4 text-2xl font-semibold tracking-tight">Under the hood</h2>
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
