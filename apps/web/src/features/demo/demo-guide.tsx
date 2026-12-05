import { CheckCircle2, History, Laptop, Play, RotateCcw, Tablet, WifiOff, type LucideIcon } from "lucide-react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { demoSteps } from "./demo-session";

interface Chapter {
  icon: LucideIcon;
  title: string;
  text: string;
  last: number;
}

export const chapters: Chapter[] = [
  { icon: Laptop, title: "Work on Laptop A", text: "A sales dashboard is edited. StateSync records each change and where you are.", last: 6 },
  { icon: WifiOff, title: "The internet drops", text: "Laptop A goes offline. New edits wait safely on that device.", last: 8 },
  { icon: Tablet, title: "Pick up on Tablet B", text: "The tablet restores what reached the server and says what may be missing.", last: 10 },
  { icon: History, title: "Reconnect and decide", text: "Both devices changed the same title. You choose, and the two devices match.", last: 14 },
];

export function DemoIntro({ busy, disabled, failure, onStart }: { busy: boolean; disabled: boolean; failure: string | null; onStart: () => void }) {
  return (
    <div className="mx-auto max-w-4xl py-6 text-center md:py-12">
      <h1 className="text-balance text-3xl font-semibold tracking-tight md:text-5xl">See your work follow you to another device</h1>
      <p className="mx-auto mt-4 max-w-xl text-base text-muted">A guided story in four parts. No account needed.</p>
      <ol className="mt-8 grid gap-3 text-left sm:grid-cols-2 lg:grid-cols-4">
        {chapters.map(({ icon: Icon, title, text }, index) => (
          <li key={title} className="rounded-xl border bg-surface p-4">
            <p className="flex items-center justify-between text-primary"><Icon size={20} /><span className="text-sm font-semibold">{index + 1}</span></p>
            <h2 className="mt-3 text-base font-medium">{title}</h2>
            <p className="mt-1 text-sm leading-relaxed text-muted">{text}</p>
          </li>
        ))}
      </ol>
      <Button variant="primary" size="lg" className="mt-8 h-14 px-10 text-base" disabled={disabled} onClick={onStart}>{busy ? "Preparing…" : "Start Live Demo"}</Button>
      <p className="mt-3 text-sm text-muted">The first start can take up to a minute while the free server wakes up.</p>
      {failure ? <p role="alert" className="mx-auto mt-3 max-w-md rounded-lg border border-danger/40 p-3 text-sm text-danger">{failure}. If the server was asleep, wait a few seconds and start again.</p> : null}
    </div>
  );
}

interface GuideProps {
  done: number;
  busy: boolean;
  playing: boolean;
  failure: string | null;
  onNext: () => void;
  onPlay: () => void;
  onPause: () => void;
  onRestart: () => void;
}

export function DemoGuide({ done, busy, playing, failure, onNext, onPlay, onPause, onRestart }: GuideProps) {
  const total = demoSteps.length;
  const finished = done === total;
  const index = chapters.findIndex((chapter) => Math.max(0, done - 1) <= chapter.last);
  const chapter = chapters[index] ?? chapters[0]!;
  const Icon = finished ? CheckCircle2 : chapter.icon;
  const next = demoSteps[done];
  return (
    <section aria-label="Demo guide" className="mb-4 overflow-hidden rounded-2xl border-2 border-primary/60 bg-surface">
      <div className="h-1.5 bg-border" role="progressbar" aria-label="Demo progress" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done}>
        <div className="h-full bg-primary transition-all duration-500" style={{ width: `${(done / total) * 100}%` }} />
      </div>
      <div className="flex flex-col gap-4 p-4 lg:flex-row lg:items-center">
        <div className="flex min-w-0 flex-1 gap-3" aria-live="polite">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-primary text-background"><Icon size={22} /></span>
          <div className="min-w-0">
            <p className="text-sm text-muted">{finished ? `All ${total} steps complete` : done ? `Part ${index + 1} of ${chapters.length}, step ${done} of ${total}` : "Ready to begin"}</p>
            <h2 className="text-lg font-semibold leading-snug">{finished ? "Both devices now match, and the conflict was your decision" : done ? chapter.title : "Press Auto play to watch the whole story"}</h2>
            <p className="mt-0.5 text-sm text-foreground/85">{finished ? "Scroll down to see the recovery timeline, or try it with your own account." : done ? chapter.text : "Or use Run next step to go at your own pace."}</p>
            {next && done ? <p className="mt-1 text-sm text-primary">Next: {next.title}</p> : null}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {finished ? <Button asChild variant="primary" size="lg"><Link to="/register">Try it yourself</Link></Button> : (
            <>
              {playing ? <Button variant="primary" size="lg" onClick={onPause}>Pause</Button> : <Button variant="primary" size="lg" disabled={busy} onClick={onPlay}><Play size={15} /> Auto play</Button>}
              <Button size="lg" disabled={busy || playing} onClick={onNext}>Run next step</Button>
            </>
          )}
          <Button size="lg" className="w-11 px-0" aria-label="Restart demo" title="Restart demo" disabled={busy} onClick={onRestart}><RotateCcw size={15} /></Button>
        </div>
      </div>
      {failure ? <p role="alert" className="border-t border-danger/40 p-3 text-sm text-danger">{failure}</p> : null}
    </section>
  );
}
