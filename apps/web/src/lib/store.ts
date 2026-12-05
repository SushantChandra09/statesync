import { StateSyncStore } from "@/engine/store";

export const localStore = new StateSyncStore();
export const apiBaseUrl = import.meta.env.VITE_API_URL ?? "";
