import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { UserDto } from "@statesync/shared";
import { create } from "zustand";
import { ApiError, createApiClient } from "./api-client";
import { describeBrowser } from "./device";
import { apiBaseUrl, localStore } from "./store";

interface StoredAuth {
  token: string;
  user: UserDto;
  deviceId: string;
}

const supabase: SupabaseClient | null =
  import.meta.env.VITE_SUPABASE_URL && import.meta.env.VITE_SUPABASE_ANON_KEY
    ? createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_ANON_KEY, {
        auth: {
          storage: {
            getItem: (key) => localStore.read<string>(`supabase:${key}`),
            setItem: (key, value) => localStore.write(`supabase:${key}`, value),
            removeItem: (key) => localStore.cache.delete(`supabase:${key}`),
          },
        },
      })
    : null;

export const usesSupabase = supabase !== null;

const linkError = new URLSearchParams(window.location.hash.slice(1)).get("error_description");
let establishing: { token: string; done: Promise<void> } | null = null;

interface AuthState {
  status: "loading" | "anonymous" | "authenticated";
  session: StoredAuth | null;
  notice: string | null;
  restore: () => Promise<void>;
  signIn: (email: string, password: string) => Promise<void>;
  register: (name: string, email: string, password: string) => Promise<string | null>;
  signOut: () => Promise<void>;
}

async function currentToken(): Promise<string | null> {
  const stored = useAuth.getState().session?.token ?? null;
  if (!supabase) return stored;
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? stored;
}

export const api = createApiClient({
  baseUrl: apiBaseUrl,
  getToken: currentToken,
  getDeviceId: () => useAuth.getState().session?.deviceId ?? null,
  onUnauthorized: (error) => void expire(error.message),
});

export const authToken = currentToken;

async function expire(notice: string) {
  await localStore.cache.delete("auth");
  await supabase?.auth.signOut({ scope: "local" });
  useAuth.setState({ status: "anonymous", session: null, notice });
}

export async function registerDevice(token: string, userId: string, name?: string) {
  const client = createApiClient({ baseUrl: apiBaseUrl, getToken: () => token, getDeviceId: () => null });
  const profile = describeBrowser();
  const keyName = `clientKey:${userId}`;
  const attempt = async (clientKey: string) => {
    await localStore.write(keyName, clientKey);
    return client.post<{ id: string }>("/auth/device", { ...profile, name: name ?? profile.name, clientKey });
  };
  try {
    return await attempt((await localStore.read<string>(keyName)) ?? crypto.randomUUID());
  } catch (error) {
    if (error instanceof ApiError && error.code === "DEVICE_REVOKED") return attempt(crypto.randomUUID());
    throw error;
  }
}

function establish(token: string): Promise<void> {
  if (establishing?.token === token) return establishing.done;
  const done = createSession(token).finally(() => (establishing = null));
  establishing = { token, done };
  return done;
}

async function adoptSupabaseSession(token: string) {
  try {
    await establish(token);
  } catch (error) {
    useAuth.setState({ status: "anonymous", session: null, notice: `Your email is confirmed, but sign-in failed: ${error instanceof Error ? error.message : "unknown error"}` });
  }
}

async function createSession(token: string) {
  const client = createApiClient({ baseUrl: apiBaseUrl, getToken: () => token, getDeviceId: () => null });
  const user = await client.get<UserDto>("/auth/me");
  const device = await registerDevice(token, user.id);
  const session = { token, user, deviceId: device.id };
  await localStore.write("auth", session);
  useAuth.setState({ status: "authenticated", session, notice: null });
}

export const useAuth = create<AuthState>((set, get) => ({
  status: "loading",
  session: null,
  notice: null,
  restore: async () => {
    const session = await localStore.read<StoredAuth>("auth");
    if (session) return set({ status: "authenticated", session });
    const confirmed = supabase ? (await supabase.auth.getSession()).data.session : null;
    if (confirmed) return adoptSupabaseSession(confirmed.access_token);
    set({ status: "anonymous", notice: linkError });
  },
  signIn: async (email, password) => {
    if (supabase) {
      const { data, error } = await supabase.auth.signInWithPassword({ email, password });
      if (error || !data.session) throw new Error(error?.message ?? "Sign in failed");
      return establish(data.session.access_token);
    }
    const result = await api.post<{ token: string }>("/auth/login", { email, password });
    await establish(result.token);
  },
  register: async (name, email, password) => {
    if (supabase) {
      const { data, error } = await supabase.auth.signUp({ email, password, options: { data: { name }, emailRedirectTo: `${window.location.origin}/login` } });
      if (error) throw new Error(error.message);
      if (!data.session) return "Check your email to confirm the account, then sign in.";
      await establish(data.session.access_token);
      return null;
    }
    const result = await api.post<{ token: string }>("/auth/register", { name, email, password });
    await establish(result.token);
    return null;
  },
  signOut: async () => {
    if (get().session) await api.post("/auth/logout").catch(() => undefined);
    await expire("You have signed out. Unsynced changes stay on this device until you sign back in.");
  },
}));

supabase?.auth.onAuthStateChange((event, session) => {
  if (event !== "SIGNED_IN" || !session) return;
  setTimeout(() => {
    if (useAuth.getState().status === "anonymous") void adoptSupabaseSession(session.access_token);
  }, 0);
});
