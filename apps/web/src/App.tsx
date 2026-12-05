import { lazy, Suspense, useEffect } from "react";
import { Link, Route, Routes } from "react-router-dom";
import { ProtectedLayout } from "@/components/layout";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/primitives";
import { useAuth } from "@/lib/auth";

const Landing = lazy(() => import("@/pages/landing"));
const AuthPage = lazy(() => import("@/pages/auth"));
const Dashboard = lazy(() => import("@/pages/dashboard"));
const Workspace = lazy(() => import("@/pages/workspace"));
const Recovery = lazy(() => import("@/pages/recovery"));
const Devices = lazy(() => import("@/pages/devices"));
const HistoryPage = lazy(() => import("@/pages/history"));
const Conflicts = lazy(() => import("@/pages/conflicts"));
const Demo = lazy(() => import("@/pages/demo"));

const NotFound = () => (
  <div className="grid min-h-screen place-items-center text-center">
    <div>
      <p className="text-lg font-semibold">This page does not exist</p>
      <Button asChild className="mt-4"><Link to="/">Go home</Link></Button>
    </div>
  </div>
);

export function App() {
  const restore = useAuth((state) => state.restore);
  useEffect(() => void restore(), [restore]);
  return (
    <Suspense fallback={<Spinner />}>
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/login" element={<AuthPage mode="login" />} />
        <Route path="/register" element={<AuthPage mode="register" />} />
        <Route path="/demo" element={<Demo />} />
        <Route path="/app" element={<ProtectedLayout />}>
          <Route index element={<Dashboard />} />
          <Route path="workspaces/:workspaceId" element={<Workspace />} />
          <Route path="recovery" element={<Recovery />} />
          <Route path="devices" element={<Devices />} />
          <Route path="history/:workspaceId?" element={<HistoryPage />} />
          <Route path="conflicts" element={<Conflicts />} />
        </Route>
        <Route path="*" element={<NotFound />} />
      </Routes>
    </Suspense>
  );
}
