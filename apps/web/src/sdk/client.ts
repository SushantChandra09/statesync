import type { CapsuleCreatedDto, CapsuleDelta, CapsuleDto } from "@statesync/shared";

export class ApiProblem extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export class CapsuleApi {
  constructor(private readonly base: string) {}

  private async call<T>(method: string, path: string, secret: string | null, body?: unknown, keepalive = false): Promise<T> {
    let response: Response;
    try {
      response = await fetch(`${this.base}/api/capsules${path}`, {
        method,
        keepalive,
        headers: { ...(body === undefined ? {} : { "content-type": "application/json" }), ...(secret ? { authorization: `Bearer ${secret}` } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      throw new ApiProblem(0, "The StateSync server cannot be reached");
    }
    if (response.status === 204) return undefined as T;
    const payload: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      const message = payload && typeof payload === "object" && "error" in payload && payload.error && typeof payload.error === "object" && "message" in payload.error ? String(payload.error.message) : "The request failed";
      throw new ApiProblem(response.status, message);
    }
    return (payload as { data: T }).data;
  }

  create(site: string) {
    return this.call<CapsuleCreatedDto>("POST", "", null, { site });
  }

  read(id: string, secret: string, since?: number) {
    return this.call<CapsuleDto>("GET", `/${id}${since === undefined ? "" : `?since=${since}`}`, secret);
  }

  push(id: string, secret: string, delta: CapsuleDelta, keepalive = false) {
    return this.call<CapsuleDto>("PUT", `/${id}`, secret, delta, keepalive);
  }

  remove(id: string, secret: string) {
    return this.call<void>("DELETE", `/${id}`, secret);
  }
}
