import type { DevicePreferences } from "@statesync/shared";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { DeviceIcon } from "@/components/status";
import { Button } from "@/components/ui/button";
import { Confirm } from "@/components/ui/dialog";
import { Badge, Card, Loaded, PageHeader } from "@/components/ui/primitives";
import { api, useAuth } from "@/lib/auth";
import { useDevices } from "@/lib/queries";
import { errorMessage, timeAgo } from "@/lib/utils";

export default function Devices() {
  const devices = useDevices();
  const queryClient = useQueryClient();
  const session = useAuth((state) => state.session);
  const signOut = useAuth((state) => state.signOut);
  const [failure, setFailure] = useState<string | null>(null);
  const current = devices.data?.find((device) => device.id === session?.deviceId);

  const savePreferences = async (preferences: DevicePreferences) => {
    setFailure(null);
    try {
      await api.patch("/devices/current/preferences", { preferences });
      await queryClient.invalidateQueries();
    } catch (error) {
      setFailure(errorMessage(error));
    }
  };

  return (
    <>
      <PageHeader title="Devices and profile" description="Registered devices, their sync position, and this device's preferences." />
      <div className="mb-4 grid gap-4 lg:grid-cols-2">
        <Card>
          <h2 className="font-medium">Profile</h2>
          <p className="mt-2">{session?.user.name}</p>
          <p className="text-xs text-muted">{session?.user.email}{session?.user.isDemo ? " · demo account" : ""}</p>
          <Button size="sm" className="mt-3" onClick={() => void signOut()}>Sign out</Button>
        </Card>
        <Card className="space-y-2">
          <h2 className="font-medium">This device's preferences</h2>
          {current ? (
            <>
              <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={current.preferences.density === "compact"} onChange={(event) => void savePreferences({ ...current.preferences, density: event.target.checked ? "compact" : "comfortable" })} /> Compact density</label>
              <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={current.preferences.reducedMotion} onChange={(event) => void savePreferences({ ...current.preferences, reducedMotion: event.target.checked })} /> Reduce motion</label>
              <p className="text-xs text-muted">Preferences stay with this device and do not follow your session elsewhere.</p>
            </>
          ) : <p className="text-xs text-muted">Loading preferences…</p>}
          {failure ? <p role="alert" className="text-xs text-danger">{failure}</p> : null}
        </Card>
      </div>
      <Loaded query={devices}>
        {(items) => (
          <ul className="divide-y rounded-xl border bg-surface">
            {items.map((device) => (
              <li key={device.id} className="flex flex-wrap items-start gap-3 p-4">
                <DeviceIcon type={device.type} size={20} />
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{device.name} {device.current ? <Badge tone="primary" className="ml-1">This device</Badge> : null}</p>
                  <p className="text-xs capitalize text-muted">{device.type} · {device.browser} · {device.os} · last active {timeAgo(device.lastSeenAt)} · {device.activeSessions} active session(s)</p>
                  {device.lastSyncedVersions.map((cursor) => <p key={cursor.workspaceId} className="text-xs text-muted">{cursor.workspaceName}: synced to version {cursor.version}, {timeAgo(cursor.syncedAt)}</p>)}
                </div>
                {device.revokedAt ? <Badge tone="danger">Revoked</Badge> : <Badge tone={device.connected ? "success" : "neutral"}>{device.connected ? "Connected" : "Disconnected"}</Badge>}
                {device.current || device.revokedAt ? null : (
                  <Confirm title={`Revoke ${device.name}?`} description="Its sign-in stops working immediately. Changes it never uploaded will not reach the server." confirmLabel="Revoke access" onConfirm={async () => { await api.delete(`/devices/${device.id}`); await queryClient.invalidateQueries(); }} trigger={(open) => <Button size="sm" variant="danger" onClick={open}>Revoke</Button>} />
                )}
              </li>
            ))}
          </ul>
        )}
      </Loaded>
    </>
  );
}
