import { z } from "zod";

export const DOCUMENT_SCHEMA_VERSION = 2;
export const CONTEXT_SCHEMA_VERSION = 2;

export const stageIds = ["overview", "selection", "configuration", "filters", "preview", "review"] as const;
export const stageLabels: Record<StageId, string> = {
  overview: "Dashboard overview",
  selection: "Component selection",
  configuration: "Component configuration",
  filters: "Filter configuration",
  preview: "Preview",
  review: "Final review",
};
export const chartTypes = ["kpi", "bar", "line", "area", "pie"] as const;
export const metrics = ["revenue", "orders", "profit"] as const;
export const dimensions = ["month", "region", "channel", "product"] as const;
export const globalRegions = ["all", "North America", "Europe", "Asia Pacific", "Latin America"] as const;
export const indiaRegions = ["all", "North India", "South India", "East India", "West India"] as const;
export const regions = [...globalRegions, "North India", "South India", "East India", "West India"] as const;
export const markets = ["global", "india"] as const;
export const channels = ["all", "Direct", "Partner", "Online"] as const;
export const periods = ["3m", "6m", "12m"] as const;
export const accents = ["violet", "teal", "amber", "rose"] as const;

export const idSchema = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
const shortText = z.string().max(160);
const longText = z.string().max(8000);

export const widgetSchema = z.object({
  id: idSchema,
  title: shortText,
  type: z.enum(chartTypes),
  metric: z.enum(metrics),
  groupBy: z.enum(dimensions),
  accent: z.enum(accents),
  wide: z.boolean(),
  target: z.number().finite().min(0).max(1_000_000_000),
});

export const filtersSchema = z.object({
  region: z.enum(regions),
  channel: z.enum(channels),
  period: z.enum(periods),
});

export const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;
export const MAX_ENTRIES = 300;
const amount = z.number().finite().min(0).max(1_000_000_000);

export const entrySchema = z.object({
  id: idSchema,
  month: z.enum(monthNames),
  region: z.enum(regions).refine((region) => region !== "all", "Choose a region"),
  channel: z.enum(channels).refine((channel) => channel !== "all", "Choose a channel"),
  product: z.string().trim().min(1).max(40),
  revenue: amount,
  orders: amount.int(),
  profit: z.number().finite().min(-1_000_000_000).max(1_000_000_000),
});

export const pendingActionSchema = z.object({
  id: idSchema,
  type: z.enum(["add-widget", "publish", "follow-up"]),
  label: shortText,
  createdAt: z.string().datetime(),
});

export const documentSchema = z
  .object({
    schemaVersion: z.literal(DOCUMENT_SCHEMA_VERSION),
    data: z.object({
      title: shortText,
      description: z.string().max(600),
      market: z.enum(markets).optional(),
      filters: filtersSchema,
      widgets: z.record(idSchema, widgetSchema),
      widgetOrder: z.array(idSchema).max(60),
      entries: z.record(idSchema, entrySchema).refine((entries) => Object.keys(entries).length <= MAX_ENTRIES, `A dashboard holds up to ${MAX_ENTRIES} entries`).optional(),
    }),
    drafts: z.object({
      notes: longText,
      calculatorExpression: z.string().max(300),
      calculatorLabel: shortText,
    }),
    pendingActions: z.record(idSchema, pendingActionSchema),
  });

const scrollValue = z.number().finite().min(0).max(1_000_000);

export const contextSchema = z.object({
  schemaVersion: z.literal(CONTEXT_SCHEMA_VERSION),
  route: z.string().max(200).regex(/^\/[A-Za-z0-9/_-]*$/),
  workspaceId: z.string().max(64),
  stage: z.enum(stageIds),
  selectedWidgetIds: z.array(idSchema).max(60),
  panels: z.object({
    library: z.boolean(),
    inspector: z.boolean(),
    calculator: z.boolean(),
    dialog: z.enum(["none", "add-widget", "save-version"]),
  }),
  activeTab: z.enum(["data", "display", "notes"]),
  librarySearch: shortText,
  dialogDraft: z.object({ title: shortText, type: z.enum(chartTypes) }),
  scroll: z.object({ canvas: scrollValue, inspector: scrollValue, page: scrollValue.optional() }),
  lastAction: shortText,
});

export const preferencesSchema = z.object({
  density: z.enum(["comfortable", "compact"]),
  reducedMotion: z.boolean(),
});

export type StageId = (typeof stageIds)[number];
export type Widget = z.infer<typeof widgetSchema>;
export type Filters = z.infer<typeof filtersSchema>;
export type Market = (typeof markets)[number];
export type DataEntry = z.infer<typeof entrySchema>;
export type PendingAction = z.infer<typeof pendingActionSchema>;
export type WorkspaceDocument = z.infer<typeof documentSchema>;
export type OperationalContext = z.infer<typeof contextSchema>;
export type DevicePreferences = z.infer<typeof preferencesSchema>;

export function createEmptyDocument(title: string, description = ""): WorkspaceDocument {
  return {
    schemaVersion: DOCUMENT_SCHEMA_VERSION,
    data: { title, description, filters: { region: "all", channel: "all", period: "12m" }, widgets: {}, widgetOrder: [] },
    drafts: { notes: "", calculatorExpression: "", calculatorLabel: "" },
    pendingActions: {},
  };
}

export function createDefaultContext(workspaceId: string): OperationalContext {
  return {
    schemaVersion: CONTEXT_SCHEMA_VERSION,
    route: `/app/workspaces/${workspaceId}`,
    workspaceId,
    stage: "overview",
    selectedWidgetIds: [],
    panels: { library: true, inspector: true, calculator: false, dialog: "none" },
    activeTab: "data",
    librarySearch: "",
    dialogDraft: { title: "", type: "bar" },
    scroll: { canvas: 0, inspector: 0 },
    lastAction: "Opened workspace",
  };
}

export const defaultPreferences: DevicePreferences = { density: "comfortable", reducedMotion: false };
