import { MAX_ENTRIES, channels, entrySchema, globalRegions, indiaRegions, marketProducts, matchesFilters, monthNames, type DataEntry, type Market } from "@statesync/shared";
import { Plus, Trash2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Select } from "@/components/ui/field";
import { Badge, Card } from "@/components/ui/primitives";
import type { EngineSnapshot, WorkspaceEngine } from "@/engine/workspace-engine";
import { currencySymbol } from "@/lib/utils";
import { addEntry, removeEntry } from "./actions";

const blank = (market: Market | undefined) => ({
  month: "Dec" as DataEntry["month"],
  region: (market === "india" ? indiaRegions[1] : globalRegions[1]) as DataEntry["region"],
  channel: channels[1] as DataEntry["channel"],
  product: "",
  revenue: "",
  orders: "",
  profit: "",
});

function EntryForm({ market, onSave }: { market: Market | undefined; onSave: (entry: Omit<DataEntry, "id">) => void }) {
  const [form, setForm] = useState(() => blank(market));
  const [failure, setFailure] = useState<string | null>(null);
  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => setForm((current) => ({ ...current, [key]: value }));
  const regionOptions = (market === "india" ? indiaRegions : globalRegions).filter((region) => region !== "all");
  const symbol = currencySymbol(market);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!form.product.trim()) return setFailure("Enter a product name");
    if (!form.revenue) return setFailure("Enter the revenue");
    const parsed = entrySchema.omit({ id: true }).safeParse({ ...form, revenue: Number(form.revenue), orders: Number(form.orders || 0), profit: Number(form.profit || 0) });
    if (!parsed.success) return setFailure("Check the numbers. Revenue and orders cannot be negative, orders must be whole, and values go up to 1,000,000,000.");
    onSave(parsed.data);
  };

  return (
    <form className="grid gap-3 sm:grid-cols-2" onSubmit={submit} noValidate>
      <Field label="Month"><Select aria-label="Entry month" value={form.month} options={monthNames} onValueChange={(value) => set("month", value)} /></Field>
      <Field label="Region"><Select aria-label="Entry region" value={form.region} options={regionOptions} onValueChange={(value) => set("region", value)} /></Field>
      <Field label="Channel"><Select aria-label="Entry channel" value={form.channel} options={channels.filter((channel) => channel !== "all")} onValueChange={(value) => set("channel", value)} /></Field>
      <Field label="Product"><Input aria-label="Entry product" list="entry-products" maxLength={40} placeholder="Pick one or type a new name" value={form.product} onChange={(event) => set("product", event.target.value)} /></Field>
      <datalist id="entry-products">{marketProducts(market).map((product) => <option key={product} value={product} />)}</datalist>
      <Field label={`Revenue (${symbol})`}><Input aria-label="Entry revenue" type="number" inputMode="decimal" min={0} value={form.revenue} onChange={(event) => set("revenue", event.target.value)} /></Field>
      <Field label="Orders"><Input aria-label="Entry orders" type="number" inputMode="numeric" min={0} value={form.orders} onChange={(event) => set("orders", event.target.value)} /></Field>
      <Field label={`Profit (${symbol})`}><Input aria-label="Entry profit" type="number" inputMode="decimal" value={form.profit} onChange={(event) => set("profit", event.target.value)} /></Field>
      {failure ? <p role="alert" className="text-sm text-danger sm:col-span-2">{failure}</p> : null}
      <div className="flex justify-end sm:col-span-2"><Button type="submit" variant="primary">Add to dashboard</Button></div>
    </form>
  );
}

export function DataPanel({ engine, snapshot }: { engine: WorkspaceEngine; snapshot: EngineSnapshot }) {
  const [adding, setAdding] = useState(false);
  const { market, filters } = snapshot.document.data;
  const entries = Object.values(snapshot.document.data.entries ?? {});
  const money = (value: number) => `${currencySymbol(market)}${value.toLocaleString(market === "india" ? "en-IN" : "en-US")}`;
  return (
    <Card className="space-y-3" role="region" aria-label="Your data">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-medium">Your data</h2>
          <p className="text-sm text-muted">{entries.length ? `${entries.length} entry(ies) added to the sample figures in your charts.` : "Add your own sales figures. Charts include them straight away."}</p>
        </div>
        <Button variant="primary" disabled={entries.length >= MAX_ENTRIES} onClick={() => setAdding(true)}><Plus size={14} /> Add data</Button>
      </div>
      {entries.length ? (
        <ul className="max-h-52 divide-y overflow-y-auto rounded-lg border bg-background">
          {entries.map((entry) => (
            <li key={entry.id} className="flex items-center gap-3 px-3 py-2 text-sm">
              <div className="min-w-0 flex-1">
                <p className="break-words font-medium">{entry.product} · {entry.month}</p>
                <p className="text-xs text-muted">{entry.region} · {entry.channel} · Revenue {money(entry.revenue)} · Orders {entry.orders.toLocaleString()} · Profit {money(entry.profit)}</p>
              </div>
              {matchesFilters(entry, filters) ? null : <Badge tone="warning">Hidden by filters</Badge>}
              <Button variant="ghost" size="icon" aria-label={`Remove data for ${entry.product}, ${entry.month}`} onClick={() => removeEntry(engine, entry.id)}><Trash2 size={14} /></Button>
            </li>
          ))}
        </ul>
      ) : null}
      <Dialog open={adding} onOpenChange={setAdding} title="Add data" description="One sales figure. It saves on this device first and syncs to your other devices.">
        <EntryForm market={market} onSave={(entry) => { addEntry(engine, entry); setAdding(false); }} />
      </Dialog>
    </Card>
  );
}
