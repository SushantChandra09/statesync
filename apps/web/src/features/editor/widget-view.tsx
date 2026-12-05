import { aggregateSales, type DataEntry, type Filters, type Market, type Widget } from "@statesync/shared";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { currencySymbol, formatAmount } from "@/lib/utils";

const accentColors: Record<Widget["accent"], string> = { violet: "#9b9cf9", teal: "#5ed3b3", amber: "#f2bc57", rose: "#f08797" };
const palette = Object.values(accentColors);
const axis = { stroke: "#8b93a7", fontSize: 10, tickLine: false, axisLine: false } as const;

export function WidgetView({ widget, filters, market = "global", entries }: { widget: Widget; filters: Filters; market?: Market; entries?: Record<string, DataEntry> }) {
  const data = aggregateSales(filters, widget.metric, widget.groupBy, market, Object.values(entries ?? {}));
  const amount = (value: number) => formatAmount(value, market);
  const symbol = widget.metric === "orders" ? "" : currencySymbol(market);
  const tooltip = <Tooltip contentStyle={{ background: "#12141a", border: "1px solid #282b34", borderRadius: 8, fontSize: 11 }} formatter={(value: number) => `${symbol}${value.toLocaleString(market === "india" ? "en-IN" : "en-US")}`} cursor={{ fill: "#ffffff08" }} />;
  const color = accentColors[widget.accent];
  if (widget.type === "kpi") {
    const total = data.reduce((sum, entry) => sum + entry.value, 0);
    const progress = widget.target ? Math.round((total / widget.target) * 100) : null;
    return (
      <div className="flex h-40 flex-col justify-center">
        <p className="text-3xl font-semibold tracking-tight" style={{ color }}>{symbol}{amount(total)}</p>
        <p className="mt-1 text-xs capitalize text-muted">{widget.metric} · {filters.period}</p>
        {progress === null ? null : (
          <div className="mt-4">
            <div className="h-1.5 overflow-hidden rounded bg-raised"><div className="h-full" style={{ width: `${Math.min(100, progress)}%`, background: color }} /></div>
            <p className="mt-1.5 text-[11px] text-muted">{progress}% of {amount(widget.target)} target</p>
          </div>
        )}
      </div>
    );
  }
  const common = { data, margin: { top: 8, right: 8, bottom: 0, left: -12 } };
  const frame = [
    <CartesianGrid key="grid" stroke="#282b34" vertical={false} />,
    <XAxis key="x" dataKey="label" {...axis} />,
    <YAxis key="y" tickFormatter={amount} {...axis} />,
  ];
  return (
    <div className="h-40" role="img" aria-label={`${widget.title}: ${widget.metric} by ${widget.groupBy}`}>
      <ResponsiveContainer width="100%" height="100%">
        {widget.type === "bar" ? (
          <BarChart {...common}>{frame}{tooltip}<Bar dataKey="value" fill={color} radius={[4, 4, 0, 0]} isAnimationActive={false} /></BarChart>
        ) : widget.type === "line" ? (
          <LineChart {...common}>{frame}{tooltip}<Line dataKey="value" stroke={color} strokeWidth={2} dot={false} isAnimationActive={false} /></LineChart>
        ) : widget.type === "area" ? (
          <AreaChart {...common}>{frame}{tooltip}<Area dataKey="value" stroke={color} fill={color} fillOpacity={0.14} strokeWidth={2} isAnimationActive={false} /></AreaChart>
        ) : (
          <PieChart>{tooltip}<Pie data={data} dataKey="value" nameKey="label" innerRadius={42} outerRadius={70} stroke="none" isAnimationActive={false} label={({ name }: { name: string }) => name} fontSize={10}>{data.map((entry, index) => <Cell key={entry.label} fill={palette[(index + palette.indexOf(color)) % palette.length]} />)}</Pie></PieChart>
        )}
      </ResponsiveContainer>
    </div>
  );
}
