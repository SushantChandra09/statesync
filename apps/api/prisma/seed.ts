import { createDefaultContext, createSampleDocument, diffDocuments, stampChanges } from "@statesync/shared";
import { hashPassword } from "../src/auth";
import { createDatabase, toJson } from "../src/db";
import { createWorkspace } from "../src/services/workspaces";

const databaseUrl = process.env.DATABASE_URL;
const password = process.env.SEED_PASSWORD;
if (!databaseUrl || !password || password.length < 8) throw new Error("Set DATABASE_URL and SEED_PASSWORD (8+ characters) before seeding");

const database = createDatabase(databaseUrl);
const email = "analyst@statesync.demo";
const authSubject = "local:seed-analyst";

await database.user.deleteMany({ where: { authSubject } });
const user = await database.user.create({ data: { authSubject, email, name: "Priya Analyst", passwordHash: await hashPassword(password) } });
const device = await database.device.create({
  data: { userId: user.id, clientKey: crypto.randomUUID(), name: "Office Laptop", type: "laptop", browser: "Chrome", os: "macOS" },
});
const workspace = await createWorkspace(database, user.id, device.id, { name: "Q4 Revenue Command Center", description: "Board-ready view of sales performance", template: "sales" });
const original = createSampleDocument(workspace.name);
original.data.description = workspace.description;
const edited = structuredClone(original);
edited.data.filters.region = "Europe";
edited.data.widgets["region-bar"]!.title = "European profit";
edited.drafts.notes = "Check the Partner channel dip before Friday.";
const changes = diffDocuments(original, edited);
await database.workspace.update({ where: { id: workspace.id }, data: { version: 2, document: toJson(edited), fieldVersions: toJson(stampChanges({}, changes, 2, device.id)) } });
await database.stateSnapshot.create({ data: { workspaceId: workspace.id, deviceId: device.id, version: 2, kind: "SYNC", label: "Narrowed review to Europe", document: toJson(edited), changes: toJson(changes) } });
await database.session.create({
  data: {
    userId: user.id,
    workspaceId: workspace.id,
    deviceId: device.id,
    lastSyncedVersion: 2,
    contextSequence: 1,
    context: toJson({ ...createDefaultContext(workspace.id), stage: "configuration", selectedWidgetIds: ["region-bar"], lastAction: "Renamed the regional profit chart" }),
  },
});
await createWorkspace(database, user.id, device.id, { name: "Partner Channel Review", description: "", template: "blank" });
process.stdout.write(`Seeded ${email}\n`);
await database.$disconnect();
