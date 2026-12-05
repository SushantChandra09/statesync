import { useQueryClient } from "@tanstack/react-query";
import { Activity, GitMerge, History, LayoutDashboard, LogOut, MonitorSmartphone, PlayCircle, RotateCcw, WifiOff } from "lucide-react";
import { Suspense, useEffect } from "react";
import { Link, Navigate, NavLink, Outlet, useLocation } from "react-router-dom";
import { authToken, useAuth } from "@/lib/auth";
import { flushQueuedWorkspaces } from "@/lib/offline";
import { useConflicts, useDevices } from "@/lib/queries";
import { connectRealtime } from "@/lib/realtime";
import { useOnline } from "@/lib/use-online";
import { cn } from "@/lib/utils";
import { Button } from "./ui/button";
import { Spinner } from "./ui/primitives";

export const Logo = () => (
  <Link to="/" className="flex items-center gap-2 font-semibold tracking-tight">
    <img src="/icon.svg" alt="" className="h-6 w-6" /> StateSync
  </Link>
);

const links = [
  { to: "/app", label: "Dashboard", icon: LayoutDashboard, end: true },
  { to: "/app/recovery", label: "Recovery", icon: RotateCcw },
  { to: "/app/conflicts", label: "Conflicts", icon: GitMerge },
  { to: "/app/history", label: "History", icon: History },
  { to: "/app/devices", label: "Devices", icon: MonitorSmartphone },
  { to: "/demo", label: "Live demo", icon: PlayCircle },
];

function useAccountSync() {
  const session = useAuth((state) => state.session);
  const online = useOnline();
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!session || !online) return;
    const refresh = () => void queryClient.invalidateQueries();
    void flushQueuedWorkspaces(session.user.id).then(refresh).catch(() => undefined);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const socket = connectRealtime(authToken, session.deviceId, () => {
      clearTimeout(timer);
      timer = setTimeout(refresh, 300);
    });
    return () => {
      clearTimeout(timer);
      socket.close();
    };
  }, [session, online, queryClient]);
}

function Shell() {
  const session = useAuth((state) => state.session);
  const signOut = useAuth((state) => state.signOut);
  const online = useOnline();
  const devices = useDevices();
  const conflicts = useConflicts();
  const openConflicts = conflicts.data?.filter((conflict) => conflict.status === "OPEN").length ?? 0;
  const preferences = devices.data?.find((device) => device.id === session?.deviceId)?.preferences;
  useAccountSync();
  useEffect(() => {
    document.documentElement.classList.toggle("compact", preferences?.density === "compact");
    document.documentElement.classList.toggle("reduce-motion", preferences?.reducedMotion === true);
  }, [preferences]);

  return (
    <div className="min-h-screen md:grid md:grid-cols-[13rem_minmax(0,1fr)]">
      <aside className="flex flex-col gap-4 border-b bg-surface p-3 md:sticky md:top-0 md:h-screen md:border-b-0 md:border-r">
        <div className="flex items-center justify-between px-2 py-1">
          <Logo />
          <Button variant="ghost" size="icon" className="md:hidden" aria-label="Sign out" onClick={() => void signOut()}><LogOut size={14} /></Button>
        </div>
        <nav className="flex gap-1 overflow-x-auto md:flex-col">
          {links.map(({ to, label, icon: Icon, end }) => (
            <NavLink key={to} to={to} end={end} className={({ isActive }) => cn("flex items-center gap-2.5 whitespace-nowrap rounded-lg px-3 py-2 text-muted hover:bg-raised hover:text-foreground", isActive && "bg-raised text-foreground")}>
              <Icon size={15} /> {label}
              {to === "/app/conflicts" && openConflicts ? <span className="ml-auto rounded bg-danger/20 px-1.5 text-[11px] text-danger">{openConflicts}</span> : null}
            </NavLink>
          ))}
        </nav>
        <div className="mt-auto hidden border-t pt-3 md:block">
          <p className="flex items-center gap-2 px-2 text-xs"><Activity size={12} className={online ? "text-success" : "text-warning"} /> {online ? "Online" : "Offline"}</p>
          <p className="mt-2 truncate px-2 font-medium">{session?.user.name}</p>
          <p className="truncate px-2 text-xs text-muted">{session?.user.email}</p>
          <Button variant="ghost" size="sm" className="mt-2 w-full justify-start" onClick={() => void signOut()}><LogOut size={13} /> Sign out</Button>
        </div>
      </aside>
      <div className="min-w-0">
        {online ? null : <p role="status" className="flex items-center gap-2 border-b border-warning/30 bg-warning/10 px-5 py-2 text-xs text-warning"><WifiOff size={13} /> Offline. Cached data is shown and edits stay on this device until you reconnect.</p>}
        <main className="mx-auto max-w-[100rem] p-4 md:p-6">
          <Suspense fallback={<Spinner />}><Outlet /></Suspense>
        </main>
      </div>
    </div>
  );
}

export function ProtectedLayout() {
  const status = useAuth((state) => state.status);
  const location = useLocation();
  if (status === "loading") return <Spinner label="Restoring your sign-in" />;
  if (status === "anonymous") return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  return <Shell />;
}
