import type { CapsuleDelta, CapsuleState } from "@statesync/shared";
import { createBadge, type Badge } from "./badge";
import { currentRoute, describeControl, indexControls, isUntouched, readControl, scrollRatio, scrollToRatio, writeControl, type Value } from "./capture";
import { ApiProblem, CapsuleApi } from "./client";
import { deviceId, deviceLabel, mergeDeltas, readCredentials, readPending, writeCredentials, writePending, type Credentials } from "./storage";

export interface Options {
  api: string;
  site: string;
  badge: boolean;
  exclude: string;
}

type CustomValue = string | number | boolean;
type Handler = (value: CustomValue) => void;
type Field = CapsuleState["fields"][string];

const emptyState = (): CapsuleState => ({ fields: {}, custom: {}, route: null, scroll: {} });
const prettify = (identity: string) => identity.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[-_.:]+/g, " ").replace(/^radio /, "").trim().replace(/^./, (letter) => letter.toUpperCase());
const show = (value: string | number | boolean) => (typeof value === "boolean" ? (value ? "Yes" : "No") : String(value));
const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

class Controller {
  private readonly api: CapsuleApi;
  private readonly device = { id: deviceId(), label: deviceLabel() };
  private credentials: Credentials | null;
  private state: CapsuleState = emptyState();
  private revision = 0;
  private seen = "";
  private unsent: CapsuleDelta | null = null;
  private readonly touched = new Set<Element>();
  private readonly customDirty: Record<string, CustomValue | null> = {};
  private readonly customValues = new Map<string, CustomValue>();
  private readonly restoredCustom = new Map<string, CustomValue>();
  private readonly handlers = new Map<string, Handler[]>();
  private readonly labels = new Map<string, string>();
  private readonly waiting = new Map<string, Field>();
  private scrollDirty = false;
  private active = false;
  private declined = false;
  private applying = false;
  private timer: number | undefined;
  private queue: Promise<void> = Promise.resolve();
  private creating: Promise<Credentials> | null = null;
  private badge: Badge | null = null;
  private observer: MutationObserver | null = null;
  readonly ready: Promise<void>;

  constructor(private readonly options: Options) {
    this.api = new CapsuleApi(options.api);
    this.credentials = readCredentials(options.site);
    this.ready = new Promise((resolve) => {
      const begin = () => void this.start().finally(resolve);
      if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", begin, { once: true });
      else begin();
    });
  }

  private async start() {
    this.adoptLink();
    if (this.options.badge) {
      this.badge = createBadge({ link: () => this.link(), saved: () => this.savedList(), erase: () => this.erase() });
      this.badge.status("idle");
    }
    this.listen();
    if (this.credentials) {
      this.unsent = await readPending(this.credentials.id);
      if (this.unsent) await this.enqueue(null, false);
      await this.pull(true);
    }
    try {
      sessionStorage.setItem("statesync:visited", "1");
    } catch {
      return;
    }
  }

  private adoptLink() {
    const match = location.hash.match(/statesync=([0-9a-f-]{36})\.([A-Za-z0-9_-]{20,100})/);
    if (!match?.[1] || !match[2]) return;
    this.credentials = { id: match[1], secret: match[2] };
    writeCredentials(this.options.site, this.credentials);
    const rest = location.hash.replace(match[0], "").replace(/^#&?|&$/g, "");
    history.replaceState(history.state, "", `${location.pathname}${location.search}${rest ? `#${rest}` : ""}`);
  }

  private listen() {
    const capture = (event: Event) => {
      if (this.applying || !(event.target instanceof Element) || event.target.closest("[data-statesync-ui]")) return;
      const control = event.target.closest("input,textarea,select,details");
      if (!control) return;
      this.declined = false;
      this.touched.add(control);
      this.active = true;
      this.schedule();
    };
    for (const type of ["input", "change", "toggle"]) document.addEventListener(type, capture, true);
    window.addEventListener(
      "scroll",
      () => {
        if (this.applying || this.declined) return;
        this.scrollDirty = true;
        if (window.scrollY > 4) this.active = true;
        this.schedule(1500);
      },
      { passive: true },
    );
    window.addEventListener("pagehide", () => void this.enqueue(this.take(), true));
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") void this.enqueue(this.take(), true);
      else void this.poll();
    });
    window.addEventListener("online", () => void this.enqueue(null, false));
    window.addEventListener("offline", () => this.badge?.status("offline"));
    for (const method of ["pushState", "replaceState"] as const) {
      const original = history[method].bind(history);
      history[method] = (...args: Parameters<History["pushState"]>) => {
        original(...args);
        window.dispatchEvent(new Event("statesync:route"));
      };
    }
    window.addEventListener("popstate", () => window.dispatchEvent(new Event("statesync:route")));
    window.addEventListener("statesync:route", () => {
      if (this.active) this.schedule();
      setTimeout(() => this.apply(this.state, false), 250);
    });
    window.setInterval(() => void this.poll(), 8000);
  }

  private schedule(delay = 700) {
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.enqueue(this.take(), false), delay);
  }

  private take(): CapsuleDelta | null {
    if (this.declined) return null;
    const index = indexControls(document, location.pathname, this.options.exclude);
    const fields: Record<string, Value | null> = {};
    for (const [key, controls] of index) {
      this.labels.set(key, describeControl(controls));
      if (controls.some((control) => this.touched.has(control))) fields[key] = readControl(controls);
    }
    const delta: CapsuleDelta = { device: this.device };
    if (Object.keys(fields).length) delta.fields = fields;
    if (Object.keys(this.customDirty).length) delta.custom = { ...this.customDirty };
    if (this.active) delta.route = currentRoute();
    if (this.scrollDirty && this.active) delta.scroll = { [location.pathname]: scrollRatio() };
    this.touched.clear();
    for (const key of Object.keys(this.customDirty)) delete this.customDirty[key];
    this.scrollDirty = false;
    const empty = !delta.fields && !delta.custom && delta.route === undefined && !delta.scroll;
    return empty ? null : delta;
  }

  private enqueue(delta: CapsuleDelta | null, keepalive: boolean): Promise<void> {
    if (delta) this.unsent = this.unsent ? mergeDeltas(this.unsent, delta) : delta;
    if (this.unsent && this.credentials) void writePending(this.credentials.id, this.unsent);
    this.queue = this.queue.then(() => this.send(keepalive));
    return this.queue;
  }

  private async send(keepalive: boolean) {
    if (!this.unsent) return;
    const delta = this.unsent;
    this.badge?.status("saving");
    try {
      const credentials = await this.ensureCapsule();
      const saved = await this.api.push(credentials.id, credentials.secret, { ...delta, device: this.device }, keepalive);
      if (this.unsent === delta) this.unsent = null;
      this.revision = saved.revision;
      this.state = saved.state;
      this.markSeen(saved.state);
      await writePending(credentials.id, this.unsent);
      this.badge?.status("saved");
    } catch (error) {
      if (error instanceof ApiProblem && error.status === 404) {
        writeCredentials(this.options.site, null);
        this.credentials = null;
        this.badge?.status("idle");
        this.schedule(300);
        return;
      }
      this.badge?.status(error instanceof ApiProblem && error.status === 0 ? "offline" : "error");
    }
  }

  private ensureCapsule(): Promise<Credentials> {
    if (this.credentials) return Promise.resolve(this.credentials);
    this.creating ??= this.api
      .create(this.options.site)
      .then((created) => {
        this.credentials = { id: created.id, secret: created.secret };
        writeCredentials(this.options.site, this.credentials);
        return this.credentials;
      })
      .finally(() => void (this.creating = null));
    return this.creating;
  }

  private async pull(initial: boolean) {
    const credentials = this.credentials;
    if (!credentials) return;
    try {
      const dto = await this.api.read(credentials.id, credentials.secret);
      this.revision = dto.revision;
      this.state = dto.state;
      this.apply(dto.state, true, initial);
      this.markSeen(dto.state);
      this.badge?.status(Object.keys(dto.state.fields).length ? "saved" : "idle");
    } catch (error) {
      if (error instanceof ApiProblem && error.status === 404) {
        writeCredentials(this.options.site, null);
        this.credentials = null;
        this.state = emptyState();
      } else this.badge?.status("offline");
    }
  }

  private foreignLatest(state: CapsuleState): string {
    const times = [...Object.values(state.fields), ...Object.values(state.custom)].filter((entry) => entry.by !== this.device.id).map((entry) => entry.at);
    if (state.route && state.route.by !== this.device.id) times.push(state.route.at);
    return times.sort().pop() ?? "";
  }

  private markSeen(state: CapsuleState) {
    const latest = this.foreignLatest(state);
    if (latest > this.seen) this.seen = latest;
  }

  private async poll() {
    const credentials = this.credentials;
    if (!credentials || document.visibilityState !== "visible" || this.unsent) return;
    try {
      const dto = await this.api.read(credentials.id, credentials.secret, this.revision);
      if (dto.unchanged) return;
      this.revision = dto.revision;
      this.state = dto.state;
      const latest = this.foreignLatest(dto.state);
      if (latest <= this.seen) return;
      this.seen = latest;
      const source = [...Object.values(dto.state.fields)].filter((entry) => entry.by !== this.device.id).sort((a, b) => a.at.localeCompare(b.at)).pop()?.device ?? dto.state.route?.device ?? "another device";
      this.badge?.notice(`${source} changed this page. Apply their changes here?`, [{ label: "Apply", run: () => this.apply(dto.state, true, false, true) }, { label: "Not now", run: () => undefined }], 30);
    } catch {
      return;
    }
  }

  private apply(state: CapsuleState, withRoute: boolean, initial = false, force = false) {
    const index = indexControls(document, location.pathname, this.options.exclude);
    const undo: Array<() => void> = [];
    let applied = 0;
    let source = "";
    this.applying = true;
    this.waiting.clear();
    for (const [key, entry] of Object.entries(state.fields)) {
      if (!key.startsWith(`${location.pathname}::`)) continue;
      const controls = index.get(key);
      if (!controls) {
        this.waiting.set(key, entry);
        continue;
      }
      this.labels.set(key, describeControl(controls));
      if (readControl(controls) === entry.value || (!force && !isUntouched(controls))) continue;
      const before = readControl(controls);
      if (writeControl(controls, entry.value)) {
        applied += 1;
        source = entry.by === this.device.id ? "your earlier visit" : entry.device;
        undo.push(() => void writeControl(controls, before));
      }
    }
    const ratio = state.scroll[location.pathname];
    if (initial && ratio !== undefined && window.scrollY < 8 && !location.hash) setTimeout(() => scrollToRatio(ratio), 200);
    for (const [key, entry] of Object.entries(state.custom)) {
      this.restoredCustom.set(key, entry.value);
      for (const handler of this.handlers.get(key) ?? []) handler(entry.value);
    }
    setTimeout(() => void (this.applying = false), 400);
    if (applied) {
      this.badge?.notice(`Restored ${plural(applied, "field")} from ${source}.`, [{ label: "Undo", run: () => this.undo(undo) }, { label: "OK", run: () => undefined }], 14);
    }
    if (withRoute && initial) this.offerRoute(state);
    this.watchLate();
  }

  private undo(steps: Array<() => void>) {
    this.applying = true;
    steps.forEach((step) => step());
    setTimeout(() => void (this.applying = false), 400);
  }

  private offerRoute(state: CapsuleState) {
    const route = state.route;
    let visited = false;
    try {
      visited = sessionStorage.getItem("statesync:visited") === "1";
    } catch {
      visited = false;
    }
    if (!route || route.path === currentRoute() || visited) return;
    const where = route.by === this.device.id ? "earlier" : `on ${route.device}`;
    this.badge?.notice(`Continue where you left off? You were on ${route.path} ${where}.`, [{ label: "Continue", run: () => location.assign(route.path) }, { label: "Stay here", run: () => void (this.active = true, this.schedule(300)) }], 40);
  }

  private watchLate() {
    this.observer?.disconnect();
    if (!this.waiting.size) return;
    let pending: number | undefined;
    this.observer = new MutationObserver(() => {
      window.clearTimeout(pending);
      pending = window.setTimeout(() => {
        const index = indexControls(document, location.pathname, this.options.exclude);
        this.applying = true;
        for (const [key, entry] of [...this.waiting]) {
          const controls = index.get(key);
          if (!controls) continue;
          if (isUntouched(controls)) writeControl(controls, entry.value);
          this.waiting.delete(key);
        }
        setTimeout(() => void (this.applying = false), 400);
        if (!this.waiting.size) this.observer?.disconnect();
      }, 150);
    });
    this.observer.observe(document.body, { childList: true, subtree: true });
    setTimeout(() => this.observer?.disconnect(), 6000);
  }

  private savedList() {
    const items: Array<{ label: string; value: string }> = [];
    for (const [key, entry] of Object.entries(this.state.fields)) items.push({ label: this.labels.get(key) ?? prettify(key.split("::").pop() ?? key), value: show(entry.value) });
    for (const [key, entry] of Object.entries(this.state.custom)) items.push({ label: prettify(key), value: show(entry.value) });
    return items;
  }

  async link(): Promise<string> {
    const delta = this.take();
    const credentials = await this.ensureCapsule();
    await this.enqueue(delta ?? { device: this.device, route: currentRoute() }, false);
    if (this.unsent) throw new ApiProblem(0, "Your latest changes could not be saved yet");
    return `${location.origin}${location.pathname}${location.search}#statesync=${credentials.id}.${credentials.secret}`;
  }

  async erase(): Promise<void> {
    const credentials = this.credentials;
    if (credentials) {
      await this.api.remove(credentials.id, credentials.secret).catch((error: unknown) => {
        if (!(error instanceof ApiProblem && error.status === 404)) throw error;
      });
      await writePending(credentials.id, null);
    }
    writeCredentials(this.options.site, null);
    this.credentials = null;
    this.unsent = null;
    this.state = emptyState();
    this.touched.clear();
    this.active = false;
    this.declined = true;
    window.clearTimeout(this.timer);
    this.badge?.status("idle");
  }

  set(key: string, value: CustomValue | null) {
    this.declined = false;
    this.customDirty[key] = value;
    if (value === null) this.customValues.delete(key);
    else this.customValues.set(key, value);
    this.active = true;
    this.schedule();
  }

  get(key: string): CustomValue | undefined {
    return this.customValues.get(key) ?? this.restoredCustom.get(key);
  }

  on(key: string, handler: Handler) {
    this.handlers.set(key, [...(this.handlers.get(key) ?? []), handler]);
    const restored = this.restoredCustom.get(key);
    if (restored !== undefined) handler(restored);
  }

  open() {
    this.badge?.open();
  }
}

export interface StateSyncGlobal {
  init(options: Partial<Options> & { api: string }): Controller;
  set(key: string, value: CustomValue | null): void;
  get(key: string): CustomValue | undefined;
  on(key: string, handler: Handler): void;
  link(): Promise<string>;
  clear(): Promise<void>;
  ready: Promise<void>;
}

let controller: Controller | null = null;
const script = document.currentScript instanceof HTMLScriptElement ? document.currentScript : null;

const current = (): Controller => {
  if (!controller) throw new Error("StateSync.init has not been called");
  return controller;
};

const api: StateSyncGlobal = {
  init(options) {
    controller ??= new Controller({ api: options.api.replace(/\/+$/, ""), site: options.site ?? location.origin, badge: options.badge ?? true, exclude: options.exclude ?? "" });
    return controller;
  },
  set: (key, value) => current().set(key, value),
  get: (key) => current().get(key),
  on: (key, handler) => current().on(key, handler),
  link: () => current().link(),
  clear: () => current().erase(),
  get ready() {
    return controller?.ready ?? Promise.resolve();
  },
};

Object.assign(window, { StateSync: api });

if (script && script.dataset.manual === undefined) {
  const declared = script.dataset.api ?? "";
  const base = declared && !declared.includes("%") ? declared : script.src ? new URL(script.src).origin : location.origin;
  api.init({ api: base, site: script.dataset.site ?? location.origin, badge: script.dataset.badge !== "off", exclude: script.dataset.exclude ?? "" });
}
