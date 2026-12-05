import { useQuery } from "@tanstack/react-query";
import type { ActivityDto, ConflictDto, DeviceDto, HealthDto, Paged, SessionDto, WorkspaceDto } from "@statesync/shared";
import { api, useAuth } from "./auth";
import { cached } from "./offline";
import { localStore } from "./store";

const useUserQuery = <T>(name: string, path: string) => {
  const userId = useAuth((state) => state.session?.user.id);
  return useQuery({ queryKey: [userId, name], queryFn: () => cached<T>(`${userId}:${name}`, () => api.get<T>(path)) });
};

export const useWorkspaces = () => useUserQuery<WorkspaceDto[]>("workspaces", "/workspaces");
export const useSessions = () => useUserQuery<SessionDto[]>("sessions", "/sessions");
export const useDevices = () => useUserQuery<DeviceDto[]>("devices", "/devices");
export const useConflicts = () => useUserQuery<ConflictDto[]>("conflicts", "/conflicts");
export const useActivity = () => useUserQuery<Paged<ActivityDto>>("activity", "/activity?limit=8");
export const useHealth = () => useQuery({ queryKey: ["health"], queryFn: () => api.get<HealthDto>("/health"), refetchInterval: 30_000 });

export function useLocalQueue() {
  const userId = useAuth((state) => state.session?.user.id ?? "");
  return useQuery({ queryKey: [userId, "queue"], queryFn: () => localStore.operations.where("scope").equals(userId).toArray(), refetchInterval: 2000, networkMode: "always", gcTime: 0 });
}
