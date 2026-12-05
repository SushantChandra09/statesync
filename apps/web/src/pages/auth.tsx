import { zodResolver } from "@hookform/resolvers/zod";
import { credentialsSchema, registrationSchema } from "@statesync/shared";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Link, Navigate, useLocation } from "react-router-dom";
import { Logo } from "@/components/layout";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { Card } from "@/components/ui/primitives";
import { useAuth, usesSupabase } from "@/lib/auth";
import { errorMessage } from "@/lib/utils";

interface Values {
  name: string;
  email: string;
  password: string;
}

export default function AuthPage({ mode }: { mode: "login" | "register" }) {
  const registering = mode === "register";
  const { status, notice, signIn, register: createAccount } = useAuth();
  const from = (useLocation().state as { from?: string } | null)?.from ?? "/app";
  const [message, setMessage] = useState<string | null>(null);
  const { register, handleSubmit, formState } = useForm<Values>({
    resolver: zodResolver(registering ? registrationSchema : credentialsSchema),
    defaultValues: { name: "", email: "", password: "" },
  });
  if (status === "authenticated") return <Navigate to={from} replace />;
  const submit = handleSubmit(async (values) => {
    setMessage(null);
    try {
      if (registering) setMessage(await createAccount(values.name, values.email, values.password));
      else await signIn(values.email, values.password);
    } catch (error) {
      setMessage(errorMessage(error));
    }
  });
  return (
    <div className="grid min-h-screen place-items-center p-4">
      <div className="w-full max-w-sm space-y-5">
        <div className="flex justify-center"><Logo /></div>
        <Card className="p-6">
          <h1 className="text-lg font-semibold">{registering ? "Create your workspace account" : "Welcome back"}</h1>
          <p className="mb-5 mt-1 text-xs text-muted">{usesSupabase ? "Secured by Supabase Auth." : "Local authentication mode."}</p>
          {notice ? <p role="status" className="mb-3 text-xs text-warning">{notice}</p> : null}
          <form className="space-y-3" onSubmit={(event) => void submit(event)} noValidate>
            {registering ? <Field label="Name" error={formState.errors.name?.message}><Input autoComplete="name" {...register("name")} /></Field> : null}
            <Field label="Email" error={formState.errors.email?.message}><Input type="email" autoComplete="email" {...register("email")} /></Field>
            <Field label="Password" error={formState.errors.password?.message}><Input type="password" autoComplete={registering ? "new-password" : "current-password"} {...register("password")} /></Field>
            {message ? <p role="alert" className="text-xs text-danger">{message}</p> : null}
            <Button type="submit" variant="primary" className="w-full" disabled={formState.isSubmitting}>{formState.isSubmitting ? "Please wait…" : registering ? "Create account" : "Sign in"}</Button>
          </form>
          <p className="mt-4 text-center text-xs text-muted">
            {registering ? "Already registered? " : "New here? "}
            <Link className="text-primary" to={registering ? "/login" : "/register"}>{registering ? "Sign in" : "Create an account"}</Link>
          </p>
        </Card>
        <Button asChild variant="ghost" className="w-full"><Link to="/demo">Try the live demo without an account</Link></Button>
      </div>
    </div>
  );
}
