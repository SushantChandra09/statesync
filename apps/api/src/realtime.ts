import type { Server as HttpServer } from "node:http";
import { socketWorkspaceSchema } from "@statesync/shared";
import { Server, type Socket } from "socket.io";
import type { AuthService, Principal } from "./auth";
import type { Database } from "./db";

export interface Realtime {
  attach(server: HttpServer, origins: string[]): Server;
  toUser(userId: string, event: string, payload: Record<string, unknown>): void;
  isConnected(deviceId: string): boolean;
  disconnectDevice(deviceId: string): void;
  disconnectAuthSession(authSessionId: string): void;
}

type Acknowledge = (response: { ok: boolean; error?: string }) => void;

export function createRealtime(auth: AuthService, database: Database): Realtime {
  let io: Server | null = null;
  const connections = new Map<string, number>();

  function register(socket: Socket) {
    const { principal, deviceId } = socket.data as { principal: Principal; deviceId: string };
    const userRoom = `user:${principal.user.id}`;
    void socket.join([userRoom, `device:${deviceId}`, `auth:${principal.identity.authSessionId}`]);
    connections.set(deviceId, (connections.get(deviceId) ?? 0) + 1);
    io?.to(userRoom).emit("device:connected", { deviceId });
    const expiry = setTimeout(() => socket.disconnect(true), Math.max(0, principal.identity.expiresAt - Date.now()));
    let budget = 60;
    const refill = setInterval(() => (budget = 60), 10_000);

    socket.use((_packet, next) => {
      budget -= 1;
      next(budget >= 0 ? undefined : new Error("RATE_LIMITED"));
    });

    const handle = (event: string, action: (workspaceId: string) => Promise<void>) =>
      socket.on(event, async (payload: unknown, acknowledge?: Acknowledge) => {
        const reply: Acknowledge = typeof acknowledge === "function" ? acknowledge : () => undefined;
        const parsed = socketWorkspaceSchema.safeParse(payload);
        if (!parsed.success) return reply({ ok: false, error: "VALIDATION_FAILED" });
        try {
          await auth.authorizeDevice(await auth.authenticate(socket.handshake.auth.token as string), deviceId);
          await action(parsed.data.workspaceId);
          reply({ ok: true });
        } catch {
          reply({ ok: false, error: "FORBIDDEN" });
        }
      });

    handle("workspace:join", async (workspaceId) => {
      await database.workspaceMember.findFirstOrThrow({ where: { workspaceId, userId: principal.user.id }, select: { id: true } });
      await socket.join(`workspace:${workspaceId}`);
    });
    handle("workspace:leave", async (workspaceId) => {
      await socket.leave(`workspace:${workspaceId}`);
    });

    socket.on("disconnect", () => {
      clearTimeout(expiry);
      clearInterval(refill);
      const remaining = (connections.get(deviceId) ?? 1) - 1;
      if (remaining > 0) connections.set(deviceId, remaining);
      else {
        connections.delete(deviceId);
        io?.to(userRoom).emit("device:disconnected", { deviceId });
      }
    });
  }

  return {
    attach(server, origins) {
      io = new Server(server, { cors: { origin: origins }, maxHttpBufferSize: 100_000 });
      io.use(async (socket, next) => {
        try {
          const principal = await auth.authenticate(socket.handshake.auth.token as string | undefined);
          const device = await auth.authorizeDevice(principal, socket.handshake.auth.deviceId as string | undefined);
          socket.data = { principal, deviceId: device.id };
          next();
        } catch (error) {
          next(new Error(error instanceof Error && "code" in error ? String(error.code) : "UNAUTHENTICATED"));
        }
      });
      io.on("connection", register);
      return io;
    },
    toUser: (userId, event, payload) => void io?.to(`user:${userId}`).emit(event, payload),
    isConnected: (deviceId) => connections.has(deviceId),
    disconnectDevice: (deviceId) => void io?.in(`device:${deviceId}`).disconnectSockets(true),
    disconnectAuthSession: (authSessionId) => void io?.in(`auth:${authSessionId}`).disconnectSockets(true),
  };
}
