import { useEffect } from "react";
import type { WorkspaceEngine } from "@/engine/workspace-engine";

const SAVE_DELAY = 250;
const RESTORE_FRAMES = 60;
const interactions = ["wheel", "touchstart", "pointerdown", "keydown"] as const;

export function usePageScroll(engine: WorkspaceEngine, ready: boolean, recoveryId: string | undefined) {
  useEffect(() => {
    if (!ready) return;
    const target = engine.getSnapshot().context.scroll.page ?? 0;
    let frame = 0;
    let frames = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let pending: number | null = null;
    let tracking = false;

    const save = () => {
      if (timer) clearTimeout(timer);
      timer = null;
      if (pending === null) return;
      const { scroll } = engine.getSnapshot().context;
      if (Math.abs(pending - (scroll.page ?? 0)) > 4) engine.updateContext({ scroll: { ...scroll, page: pending } });
      pending = null;
    };
    const onScroll = () => {
      if (!tracking) return;
      pending = Math.max(0, Math.round(window.scrollY));
      if (!timer) timer = setTimeout(save, SAVE_DELAY);
    };
    const startTracking = () => {
      if (tracking) return;
      tracking = true;
      cancelAnimationFrame(frame);
      interactions.forEach((name) => window.removeEventListener(name, startTracking));
    };
    const restore = () => {
      window.scrollTo(0, target);
      frames += 1;
      if (Math.abs(window.scrollY - target) <= 1 || frames >= RESTORE_FRAMES) startTracking();
      else frame = requestAnimationFrame(restore);
    };
    const leave = () => {
      save();
      void engine.flush();
    };

    interactions.forEach((name) => window.addEventListener(name, startTracking, { passive: true }));
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("pagehide", leave);
    document.addEventListener("visibilitychange", leave);
    frame = requestAnimationFrame(restore);

    return () => {
      cancelAnimationFrame(frame);
      interactions.forEach((name) => window.removeEventListener(name, startTracking));
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("pagehide", leave);
      document.removeEventListener("visibilitychange", leave);
      save();
    };
  }, [engine, ready, recoveryId]);
}
