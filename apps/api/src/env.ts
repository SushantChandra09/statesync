import { z } from "zod";

const flag = z.enum(["true", "false"]).transform((value) => value === "true");

const envSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    PORT: z.coerce.number().int().positive().default(4000),
    DATABASE_URL: z.string().url(),
    WEB_ORIGIN: z.string().default("http://localhost:5173"),
    AUTH_MODE: z.enum(["local", "supabase"]).default("local"),
    JWT_SECRET: z.string().min(32, "JWT_SECRET must be at least 32 characters"),
    SUPABASE_URL: z.string().url().optional(),
    SUPABASE_JWT_SECRET: z.string().min(16).optional(),
    DEMO_ENABLED: flag.default("true"),
    GEMINI_API_KEY: z.string().min(1).optional(),
    GEMINI_MODEL: z.string().min(1).default("gemini-3.8-flash"),
  })
  .refine((env) => env.AUTH_MODE !== "supabase" || env.SUPABASE_URL, { message: "SUPABASE_URL is required when AUTH_MODE=supabase", path: ["SUPABASE_URL"] });

export type Env = z.infer<typeof envSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const cleaned = Object.fromEntries(Object.entries(source).filter(([, value]) => value !== ""));
  const parsed = envSchema.safeParse(cleaned);
  if (!parsed.success) {
    throw new Error(`Invalid environment: ${parsed.error.issues.map((issue) => `${issue.path.join(".")} ${issue.message}`).join("; ")}`);
  }
  return parsed.data;
}
