import { createEmptyDocument, monthNames, type DataEntry, type Filters, type Market, type Widget, type WorkspaceDocument } from "./schema";
import { channels, dimensions, globalRegions, indiaRegions, metrics } from "./schema";

interface SalesRecord {
  month: string;
  monthIndex: number;
  region: string;
  channel: string;
  product: string;
  revenue: number;
  orders: number;
  profit: number;
}

const months: readonly string[] = monthNames;
interface MarketProfile {
  regions: readonly string[];
  products: string[];
  scale: number;
  monthBoost: number[];
  regionOrder: number[];
}

const profiles: Record<Market, MarketProfile> = {
  global: { regions: globalRegions.slice(1), products: ["Platform", "Analytics", "Integrations", "Support"], scale: 1, monthBoost: months.map(() => 1), regionOrder: [4, 3, 2, 1] },
  india: {
    regions: indiaRegions.slice(1),
    products: ["Fashion", "Electronics", "Grocery", "Home Decor"],
    scale: 21,
    monthBoost: [1, 0.94, 1.02, 0.97, 0.95, 0.9, 0.93, 1.08, 1.15, 1.55, 1.42, 1.12],
    regionOrder: [3, 4, 1, 3.5],
  },
};

const buildRecords = ({ regions, products, scale, monthBoost, regionOrder }: MarketProfile): SalesRecord[] =>
  months.flatMap((month, monthIndex) =>
    regions.flatMap((region, regionIndex) =>
      channels.slice(1).flatMap((channel, channelIndex) =>
        products.map((product, productIndex) => {
          const seed = (monthIndex * 37 + regionIndex * 17 + channelIndex * 29 + productIndex * 13) % 23;
          const base = 4200 + monthIndex * 310 + (regionOrder[regionIndex] ?? 1) * 820 + (3 - productIndex) * 640 + seed * 145 - channelIndex * 260;
          const revenue = Math.round(base * scale * (monthBoost[monthIndex] ?? 1));
          return { month, monthIndex, region, channel, product, revenue, orders: Math.round(revenue / ((90 + seed) * scale ** 0.7)), profit: Math.round(revenue * (0.18 + (seed % 9) / 100)) };
        }),
      ),
    ),
  );

const salesRecords: Record<Market, SalesRecord[]> = { global: buildRecords(profiles.global), india: buildRecords(profiles.india) };

export const marketProducts = (market: Market = "global"): string[] => [...profiles[market].products];

export function matchesFilters(record: { month: string; region: string; channel: string }, filters: Filters): boolean {
  const span = filters.period === "3m" ? 3 : filters.period === "6m" ? 6 : 12;
  return (
    months.indexOf(record.month) >= 12 - span &&
    (filters.region === "all" || record.region === filters.region) &&
    (filters.channel === "all" || record.channel === filters.channel)
  );
}

export function aggregateSales(filters: Filters, metric: (typeof metrics)[number], groupBy: (typeof dimensions)[number], market: Market = "global", entries: DataEntry[] = []): { label: string; value: number }[] {
  const totals = new Map<string, number>();
  for (const record of [...salesRecords[market], ...entries]) {
    if (!matchesFilters(record, filters)) continue;
    totals.set(record[groupBy], (totals.get(record[groupBy]) ?? 0) + record[metric]);
  }
  return [...totals].map(([label, value]) => ({ label, value }));
}

const sampleWidgets: Widget[] = [
  { id: "revenue-kpi", title: "Total revenue", type: "kpi", metric: "revenue", groupBy: "month", accent: "violet", wide: false, target: 9000000 },
  { id: "orders-kpi", title: "Orders", type: "kpi", metric: "orders", groupBy: "month", accent: "teal", wide: false, target: 90000 },
  { id: "revenue-trend", title: "Monthly revenue", type: "area", metric: "revenue", groupBy: "month", accent: "violet", wide: true, target: 800000 },
  { id: "region-bar", title: "Profit by region", type: "bar", metric: "profit", groupBy: "region", accent: "teal", wide: false, target: 0 },
  { id: "channel-mix", title: "Channel mix", type: "pie", metric: "revenue", groupBy: "channel", accent: "amber", wide: false, target: 0 },
];

export function createSampleDocument(title: string): WorkspaceDocument {
  const document = createEmptyDocument(title, "Quarterly performance across regions and channels");
  document.data.widgets = Object.fromEntries(sampleWidgets.map((widget) => [widget.id, { ...widget }]));
  document.data.widgetOrder = sampleWidgets.map((widget) => widget.id);
  return document;
}

const indiaWidgets: Partial<Record<string, Partial<Widget>>> = {
  "revenue-kpi": { target: 150000000 },
  "orders-kpi": { target: 200000 },
  "revenue-trend": { title: "Monthly revenue (festive season)", target: 25000000 },
  "region-bar": { title: "Profit by zone" },
};

export function createIndiaDocument(title: string): WorkspaceDocument {
  const document = createSampleDocument(title);
  document.data.market = "india";
  document.data.description = "BazaarNova, a fictional Indian online store: sales across zones and the festive season";
  for (const widget of Object.values(document.data.widgets)) Object.assign(widget, indiaWidgets[widget.id]);
  return document;
}
