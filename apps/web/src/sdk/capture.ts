import { isSensitiveName } from "@statesync/shared";

export type Control = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | HTMLDetailsElement;
export type Value = string | boolean;

const skippedTypes = new Set(["password", "hidden", "file", "submit", "button", "image", "reset"]);
const blockedAutocomplete = /(^|\s)(cc-|one-time-code|new-password|current-password)/;

export function isCapturable(element: Element, exclude: string): element is Control {
  if (element.closest('[data-statesync="off"]') || (exclude && element.closest(exclude))) return false;
  if (element instanceof HTMLDetailsElement) return true;
  if (!(element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement)) return false;
  if (element instanceof HTMLSelectElement && element.multiple) return false;
  if (element instanceof HTMLInputElement && skippedTypes.has(element.type)) return false;
  if (blockedAutocomplete.test(element.getAttribute("autocomplete") ?? "")) return false;
  return !(isSensitiveName(element.name) || isSensitiveName(element.id));
}

function labelText(label: HTMLLabelElement | undefined): string | null {
  if (!label) return null;
  const copy = label.cloneNode(true) as HTMLLabelElement;
  copy.querySelectorAll("input,select,textarea,option").forEach((node) => node.remove());
  return copy.textContent;
}

export function describeControl(controls: Control[]): string {
  const element = controls[0];
  if (!element) return "Field";
  if (element instanceof HTMLDetailsElement) return (element.querySelector("summary")?.textContent ?? "Section").trim().slice(0, 40);
  const group = controls.length > 1 && element instanceof HTMLInputElement && element.type === "radio" ? element.closest("fieldset")?.querySelector("legend")?.textContent : null;
  const text = element.getAttribute("aria-label") ?? group ?? labelText(element.labels?.[0]) ?? element.getAttribute("placeholder") ?? element.name ?? element.id;
  return (text ?? "Field").replace(/\s+/g, " ").trim().slice(0, 40) || "Field";
}

export function indexControls(root: ParentNode, path: string, exclude: string): Map<string, Control[]> {
  const found = Array.from(root.querySelectorAll("input,textarea,select,details")).filter((element): element is Control => isCapturable(element, exclude));
  const checkboxNames = new Map<string, number>();
  for (const element of found) if (element instanceof HTMLInputElement && element.type === "checkbox" && element.name) checkboxNames.set(element.name, (checkboxNames.get(element.name) ?? 0) + 1);
  const counters = new Map<string, number>();
  const index = new Map<string, Control[]>();
  for (const element of found) {
    const tag = element.tagName.toLowerCase();
    const explicit = element.dataset.statesyncKey;
    let identity: string;
    if (explicit) identity = explicit;
    else if (element instanceof HTMLInputElement && element.type === "radio" && element.name) identity = `radio:${element.name}`;
    else if (element instanceof HTMLInputElement && element.type === "checkbox" && element.name) identity = (checkboxNames.get(element.name) ?? 0) > 1 ? `${element.name}:${element.value}` : element.name;
    else if (!(element instanceof HTMLDetailsElement) && element.name) identity = element.name;
    else if (element.id) identity = element.id;
    else {
      const next = (counters.get(tag) ?? 0) + 1;
      counters.set(tag, next);
      identity = `${tag}-${next}`;
    }
    const key = `${path}::${identity}`;
    index.set(key, [...(index.get(key) ?? []), element]);
  }
  return index;
}

const isRadio = (element: Control): element is HTMLInputElement => element instanceof HTMLInputElement && element.type === "radio";
const isCheckbox = (element: Control): element is HTMLInputElement => element instanceof HTMLInputElement && element.type === "checkbox";

export function readControl(controls: Control[]): Value | null {
  const first = controls[0];
  if (!first) return null;
  if (isRadio(first)) return controls.filter(isRadio).find((radio) => radio.checked)?.value ?? null;
  if (isCheckbox(first)) return first.checked;
  if (first instanceof HTMLDetailsElement) return first.open;
  return first.value === "" ? null : first.value.slice(0, 5000);
}

export function isUntouched(controls: Control[]): boolean {
  const first = controls[0];
  if (!first) return false;
  if (isRadio(first)) return controls.filter(isRadio).every((radio) => radio.checked === radio.defaultChecked);
  if (isCheckbox(first)) return first.checked === first.defaultChecked;
  if (first instanceof HTMLDetailsElement) return first.open === first.hasAttribute("open");
  if (first instanceof HTMLSelectElement) return first.value === (first.querySelector("option[selected]") as HTMLOptionElement | null)?.value || first.selectedIndex <= 0;
  return first.value === "" || first.value === first.defaultValue;
}

const announce = (element: Element) => {
  element.dispatchEvent(new Event("input", { bubbles: true }));
  element.dispatchEvent(new Event("change", { bubbles: true }));
};

function setNativeValue(element: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const prototype = element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(prototype, "value")?.set;
  if (setter) setter.call(element, value);
  else element.value = value;
}

export function writeControl(controls: Control[], value: Value | null): boolean {
  const first = controls[0];
  if (!first) return false;
  if (isRadio(first)) {
    const target = controls.filter(isRadio).find((radio) => radio.value === value);
    if (value === null) controls.filter(isRadio).forEach((radio) => void (radio.checked = false));
    else if (!target) return false;
    else {
      target.checked = true;
      announce(target);
    }
    return true;
  }
  if (isCheckbox(first)) {
    first.checked = value === true;
    announce(first);
    return true;
  }
  if (first instanceof HTMLDetailsElement) {
    first.open = value === true;
    return true;
  }
  if (typeof value !== "string" && value !== null) return false;
  if (first instanceof HTMLSelectElement) {
    if (value !== null && !Array.from(first.options).some((option) => option.value === value)) return false;
    first.value = value ?? "";
    announce(first);
    return true;
  }
  setNativeValue(first, value ?? "");
  announce(first);
  return true;
}

export const scrollRatio = () => {
  const range = document.documentElement.scrollHeight - window.innerHeight;
  return range <= 0 ? 0 : Math.min(1, Math.max(0, window.scrollY / range));
};

export const scrollToRatio = (ratio: number) => {
  const range = document.documentElement.scrollHeight - window.innerHeight;
  if (range > 0) window.scrollTo({ top: ratio * range, behavior: "auto" });
};

export const currentRoute = () => `${location.pathname}${location.search}`;
