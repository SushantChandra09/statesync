import type { SyncResponseDto, RecoveryDto, SessionDto, WorkspaceStateDto } from "@statesync/shared";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
  get retryable() {
    return this.status === 0 || this.status === 429 || this.status >= 500;
  }
}

export interface ApiClientOptions {
  baseUrl: string;
  getToken: () => Promise<string | null> | string | null;
  getDeviceId: () => string | null;
  isReachable?: () => boolean;
  onUnauthorized?: (error: ApiError) => void;
}

export function createApiClient(options: ApiClientOptions) {
  async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
    if (options.isReachable && !options.isReachable()) throw new ApiError(0, "NETWORK", "You are offline");
    const token = await options.getToken();
    const deviceId = options.getDeviceId();
    let response: Response;
    try {
      response = await fetch(`${options.baseUrl}/api${path}`, {
        method,
        headers: {
          ...(body === undefined ? {} : { "content-type": "application/json" }),
          ...(token ? { authorization: `Bearer ${token}` } : {}),
          ...(deviceId ? { "x-device-id": deviceId } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(20_000),
      });
    } catch {
      throw new ApiError(0, "NETWORK", "The server cannot be reached");
    }
    if (response.status === 204) return undefined as T;
    const payload = await response.json().catch(() => null);
    if (!response.ok) {
      const error = new ApiError(response.status, payload?.error?.code ?? "HTTP_ERROR", payload?.error?.message ?? "The request failed", payload?.error?.details);
      if (response.status === 401 && token) options.onUnauthorized?.(error);
      throw error;
    }
    return payload.data as T;
  }

  return {
    get: <T>(path: string) => request<T>("GET", path),
    post: <T>(path: string, body: unknown = {}) => request<T>("POST", path, body),
    patch: <T>(path: string, body: unknown) => request<T>("PATCH", path, body),
    delete: (path: string) => request<void>("DELETE", path),
    fetchState: (workspaceId: string) => request<WorkspaceStateDto>("GET", `/state/${workspaceId}`),
    sync: (body: unknown) => request<SyncResponseDto>("POST", "/state/sync", body),
    listSessions: () => request<SessionDto[]>("GET", "/sessions"),
    recover: (sessionId: string, localPendingCount: number) => request<RecoveryDto>("POST", `/sessions/${sessionId}/recover`, { localPendingCount }),
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;
export type EngineTransport = Pick<ApiClient, "fetchState" | "sync" | "listSessions" | "recover">;
