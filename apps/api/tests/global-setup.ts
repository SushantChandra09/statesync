import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

export default async function prepareTestDatabase() {
  const connectionString = process.env.TEST_DATABASE_URL ?? "postgresql://statesync:statesync@localhost:5432/statesync_test";
  if (!new URL(connectionString).pathname.includes("test")) throw new Error("TEST_DATABASE_URL must point to a database whose name contains 'test'");
  const migrations = fileURLToPath(new URL("../prisma/migrations", import.meta.url));
  const client = new pg.Client({ connectionString });
  await client.connect();
  await client.query("DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;");
  for (const name of readdirSync(migrations).sort()) {
    const directory = join(migrations, name);
    if (statSync(directory).isDirectory()) await client.query(readFileSync(join(directory, "migration.sql"), "utf8"));
  }
  await client.end();
}
