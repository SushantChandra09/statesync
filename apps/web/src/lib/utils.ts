import type { Market } from "@statesync/shared";
import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export const cn = (...inputs: ClassValue[]) => twMerge(clsx(inputs));

export function timeAgo(iso: string | null | undefined): string {
  if (!iso) return "never";
  const seconds = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (seconds < 10) return "just now";
  if (seconds < 60) return `${seconds}s ago`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
  return `${Math.floor(seconds / 86400)}d ago`;
}

export const formatDateTime = (iso: string) => new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" });

export const compactNumber = (value: number) => new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(value);

export function formatAmount(value: number, market: Market = "global"): string {
  if (market !== "india") return compactNumber(value);
  const [divisor, suffix] = value >= 1e7 ? [1e7, " Cr"] : value >= 1e5 ? [1e5, " L"] : value >= 1e3 ? [1e3, "K"] : [1, ""];
  return `${(value / divisor).toLocaleString("en-IN", { maximumFractionDigits: 1 })}${suffix}`;
}

export const currencySymbol = (market: Market = "global") => (market === "india" ? "₹" : "$");

export const errorMessage = (error: unknown) => (error instanceof Error ? error.message : "Something went wrong");
