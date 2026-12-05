import type { StateSyncStore } from "@/engine/store";

export interface SessionGuard {
  interrupted: Promise<boolean>;
  release: () => void;
}

const attempt = <T>(task: () => T, fallback: T): T => {
  try {
    return task();
  } catch {
    return fallback;
  }
};

const closedFlag = (marker: string) => `statesync:closed:${marker}`;
const flagClosed = (marker: string) => attempt(() => localStorage.setItem(closedFlag(marker), "1"), undefined);
const unflag = (marker: string) => attempt(() => localStorage.removeItem(closedFlag(marker)), undefined);
const wasClosed = (marker: string) => attempt(() => localStorage.getItem(closedFlag(marker)) !== null, false);

export function guardSession(key: string, store: StateSyncStore): SessionGuard {
  const prefix = `open:${key}:`;
  const marker = `${prefix}${crypto.randomUUID()}`;
  let released = false;
  let unlock: (() => void) | null = null;
  let writes: Promise<unknown> = Promise.resolve();

  const queue = (task: () => PromiseLike<unknown>) => (writes = writes.then(task).catch(() => undefined));
  const mark = () => {
    unflag(marker);
    return queue(() => store.write(marker, true));
  };
  const clear = () => {
    flagClosed(marker);
    return queue(() => store.cache.delete(marker).then(() => unflag(marker)));
  };

  const inspect = async () => {
    const locks = navigator.locks;
    if (!locks) return false;
    await new Promise<void>((acquired, failed) => {
      locks
        .request(marker, () => {
          acquired();
          return released ? undefined : new Promise<void>((resolve) => (unlock = resolve));
        })
        .catch(failed);
    });
    if (released) return false;
    await mark();
    const others = (await store.cache.where("key").startsWith(prefix).primaryKeys()).filter((name) => name !== marker);
    const held = new Set((await locks.query()).held?.map((lock) => lock.name));
    let abandoned = false;
    for (const name of others) {
      if (held.has(name) || !(await store.cache.get(name))) continue;
      abandoned ||= !wasClosed(name);
      await store.cache.delete(name);
      unflag(name);
    }
    return abandoned;
  };

  const onHide = () => void clear();
  const onShow = (event: PageTransitionEvent) => {
    if (event.persisted && !released) void mark();
  };
  window.addEventListener("pagehide", onHide);
  window.addEventListener("pageshow", onShow);

  return {
    interrupted: inspect().catch(() => false),
    release: () => {
      released = true;
      void clear();
      unlock?.();
      window.removeEventListener("pagehide", onHide);
      window.removeEventListener("pageshow", onShow);
    },
  };
}
