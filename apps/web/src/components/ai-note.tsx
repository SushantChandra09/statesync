import type { AiDto } from "@statesync/shared";
import { Sparkles } from "lucide-react";
import { useState } from "react";
import type { ApiClient } from "@/lib/api-client";
import { errorMessage } from "@/lib/utils";
import { Button } from "./ui/button";
import { Badge } from "./ui/primitives";

export function AiNote({ client, path, body, label }: { client: ApiClient; path: string; body: object; label: string }) {
  const [result, setResult] = useState<AiDto | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    setFailure(null);
    try {
      setResult(await client.post<AiDto>(path, body));
    } catch (error) {
      setFailure(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-2">
      <Button size="sm" disabled={busy} onClick={() => void run()}>
        <Sparkles size={13} /> {busy ? "Thinking…" : label}
      </Button>
      {failure ? <p role="alert" className="text-xs text-danger">{failure}</p> : null}
      {result ? (
        <div className="rounded-lg border bg-background p-3 text-xs leading-relaxed">
          <Badge tone={result.source === "gemini" ? "primary" : "warning"} className="mb-2">{result.source === "gemini" ? "Gemini" : "Deterministic fallback"}</Badge>
          <p>{result.text}</p>
          {result.notice ? <p className="mt-2 text-muted">{result.notice}</p> : null}
        </div>
      ) : null}
    </div>
  );
}
