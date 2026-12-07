import qrcode from "qrcode-generator";

export type BadgeStatus = "idle" | "saving" | "saved" | "offline" | "error";

export interface BadgeHost {
  link(): Promise<string>;
  saved(): Array<{ label: string; value: string }>;
  erase(): Promise<void>;
}

export interface NoticeAction {
  label: string;
  run: () => void;
}

export interface Badge {
  status(state: BadgeStatus): void;
  notice(text: string, actions: NoticeAction[], seconds?: number): () => void;
  open(): void;
}

const statusText: Record<BadgeStatus, string> = {
  idle: "StateSync",
  saving: "Saving…",
  saved: "Saved",
  offline: "Offline, will save later",
  error: "Not saved",
};

const styles = `
:host { all: initial; }
* { box-sizing: border-box; font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
.root { position: fixed; left: 12px; bottom: 12px; z-index: 2147483000; display: flex; flex-direction: column; gap: 8px; align-items: flex-start; max-width: calc(100vw - 24px); color: #14161c; }
button { font: inherit; cursor: pointer; }
button:focus-visible, input:focus-visible { outline: 2px solid #4f46e5; outline-offset: 2px; }
.bar { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.pill.go { border-color: #4f46e5; background: #4f46e5; color: #fff; }
.pill { display: inline-flex; align-items: center; gap: 8px; padding: 8px 12px; border: 1px solid #d5d8e0; border-radius: 999px; background: #fff; color: #14161c; font-size: 13px; box-shadow: 0 4px 16px rgba(20, 22, 28, 0.18); }
.dot { width: 9px; height: 9px; border-radius: 50%; background: #8b90a0; }
.dot[data-state="saved"] { background: #16a34a; }
.dot[data-state="saving"] { background: #d97706; }
.dot[data-state="offline"] { background: #8b90a0; }
.dot[data-state="error"] { background: #dc2626; }
.panel, .notice { width: min(360px, calc(100vw - 24px)); padding: 14px; border: 1px solid #d5d8e0; border-radius: 12px; background: #fff; box-shadow: 0 8px 30px rgba(20, 22, 28, 0.22); font-size: 13px; line-height: 1.45; }
.panel[hidden] { display: none; }
h2 { margin: 0 0 4px; font-size: 15px; }
p { margin: 0 0 10px; color: #4a4f5e; }
.row { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 10px; }
.action { padding: 7px 11px; border: 1px solid #d5d8e0; border-radius: 8px; background: #f5f6fa; color: #14161c; font-size: 13px; }
.action.primary { border-color: #4f46e5; background: #4f46e5; color: #fff; }
.action.danger { border-color: #fecaca; background: #fef2f2; color: #b91c1c; }
.view { margin-bottom: 10px; }
.qr { display: block; width: 168px; height: 168px; margin: 0 auto 8px; padding: 6px; border: 1px solid #d5d8e0; border-radius: 8px; background: #fff; }
.copy { display: flex; gap: 6px; margin-bottom: 8px; }
.copy input { min-width: 0; flex: 1; padding: 6px 8px; border: 1px solid #d5d8e0; border-radius: 8px; font-size: 12px; }
ul { margin: 0; padding: 0; list-style: none; max-height: 180px; overflow: auto; border: 1px solid #e3e5ec; border-radius: 8px; }
li { display: flex; justify-content: space-between; gap: 10px; padding: 6px 8px; border-bottom: 1px solid #e3e5ec; }
li:last-child { border-bottom: 0; }
li span:first-child { color: #4a4f5e; }
li span:last-child { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
.never { margin: 0 0 10px; font-size: 12px; }
.notice { display: flex; flex-direction: column; gap: 8px; }
.notice p { margin: 0; color: #14161c; }
.notice .row { margin: 0; }
`;

function element<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, children: Array<Node | string> = []): HTMLElementTagNameMap[K] {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

export function createBadge(host: BadgeHost): Badge {
  const container = element("div");
  container.dataset.statesyncUi = "";
  container.setAttribute("data-statesync", "off");
  const shadow = container.attachShadow({ mode: "open" });
  const style = element("style", { textContent: styles });
  const root = element("div", { className: "root" });
  const notices = element("div", {});
  notices.setAttribute("aria-live", "polite");
  notices.style.display = "flex";
  notices.style.flexDirection = "column";
  notices.style.gap = "8px";
  const dot = element("span", { className: "dot" });
  const label = element("span", { textContent: statusText.idle });
  const pill = element("button", { className: "pill", type: "button" }, [dot, label]);
  pill.setAttribute("aria-expanded", "false");
  pill.setAttribute("aria-controls", "statesync-panel");
  const view = element("div", { className: "view" });
  const panel = element("section", { className: "panel", id: "statesync-panel", hidden: true });
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-label", "StateSync");

  const linkButton = element("button", { className: "action primary", type: "button", textContent: "Continue on another device" });
  const savedButton = element("button", { className: "action", type: "button", textContent: "What is saved" });
  const eraseButton = element("button", { className: "action danger", type: "button", textContent: "Delete saved data" });
  panel.append(
    element("h2", { textContent: "Resume this page anywhere" }),
    element("p", { textContent: "What you type here is saved, so you can pick it up on another device." }),
    element("div", { className: "row" }, [linkButton, savedButton]),
    view,
    element("p", { className: "never", textContent: "Passwords, card numbers and codes are never saved." }),
    eraseButton,
  );
  const shortcut = element("button", { className: "pill go", type: "button", textContent: "Continue on another device" });
  shortcut.setAttribute("aria-controls", "statesync-panel");
  const bar = element("div", { className: "bar" }, [pill, shortcut]);
  root.append(notices, panel, bar);
  shadow.append(style, root);

  const toggle = (open: boolean) => {
    panel.hidden = !open;
    pill.setAttribute("aria-expanded", String(open));
    if (!open) view.replaceChildren();
  };

  pill.addEventListener("click", () => toggle(panel.hidden));
  root.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !panel.hidden) {
      toggle(false);
      pill.focus();
    }
  });

  const showLink = () => {
    view.replaceChildren(element("p", { textContent: "Preparing your link…" }));
    host.link().then(
      (url) => {
        const code = qrcode(0, "M");
        code.addData(url);
        code.make();
        const picture = element("div", { className: "qr" });
        picture.innerHTML = code.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
        picture.setAttribute("role", "img");
        picture.setAttribute("aria-label", "QR code that opens this page on another device");
        const field = element("input", { type: "text", readOnly: true, value: url });
        field.setAttribute("aria-label", "Link to continue on another device");
        const copy = element("button", { className: "action", type: "button", textContent: "Copy" });
        copy.addEventListener("click", () => {
          field.select();
          void navigator.clipboard.writeText(url).then(
            () => void (copy.textContent = "Copied"),
            () => void (copy.textContent = "Press Ctrl+C"),
          );
        });
        view.replaceChildren(picture, element("div", { className: "copy" }, [field, copy]), element("p", { textContent: "Scan this with your phone, or open the link in another browser. Anyone with the link can continue this page, so keep it private." }));
      },
      () => void view.replaceChildren(element("p", { textContent: "The link could not be created. Check your connection and try again." })),
    );
  };

  linkButton.addEventListener("click", showLink);
  shortcut.addEventListener("click", () => {
    toggle(true);
    showLink();
  });

  savedButton.addEventListener("click", () => {
    const items = host.saved();
    if (!items.length) return void view.replaceChildren(element("p", { textContent: "Nothing is saved yet. Fill in something on this page." }));
    const list = element("ul");
    list.setAttribute("aria-label", "Saved on this page");
    for (const item of items.slice(0, 40)) list.append(element("li", {}, [element("span", { textContent: item.label }), element("span", { textContent: item.value })]));
    view.replaceChildren(list);
  });

  eraseButton.addEventListener("click", () => {
    const confirm = element("button", { className: "action danger", type: "button", textContent: "Yes, delete" });
    const cancel = element("button", { className: "action", type: "button", textContent: "Keep" });
    confirm.addEventListener("click", () => {
      view.replaceChildren(element("p", { textContent: "Deleting…" }));
      host.erase().then(
        () => void view.replaceChildren(element("p", { textContent: "Saved data deleted. Other devices can no longer continue this page." })),
        () => void view.replaceChildren(element("p", { textContent: "Could not delete right now. Try again when you are online." })),
      );
    });
    cancel.addEventListener("click", () => view.replaceChildren());
    view.replaceChildren(element("p", { textContent: "Delete everything saved for this site? Other devices will no longer be able to continue." }), element("div", { className: "row" }, [confirm, cancel]));
  });

  document.body.append(container);

  return {
    status(state) {
      label.textContent = statusText[state];
      dot.dataset.state = state;
    },
    notice(text, actions, seconds) {
      const row = element("div", { className: "row" });
      const card = element("div", { className: "notice" }, [element("p", { textContent: text }), row]);
      const close = () => card.remove();
      for (const action of actions) {
        const button = element("button", { className: "action", type: "button", textContent: action.label });
        button.addEventListener("click", () => {
          action.run();
          close();
        });
        row.append(button);
      }
      notices.append(card);
      if (seconds) setTimeout(close, seconds * 1000);
      return close;
    },
    open() {
      toggle(true);
    },
  };
}
