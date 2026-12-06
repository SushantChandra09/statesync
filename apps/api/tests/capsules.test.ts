import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { isSensitiveName } from "@statesync/shared";
import { startApplication, type TestApplication } from "./support";

let application: TestApplication;
beforeAll(async () => void (application = await startApplication({ generator: null })));
afterAll(() => application.close());

const device = (label: string) => ({ id: `${label}-device-id`, label });

async function create(site = "https://shop.example") {
  const created = await request(application.url).post("/api/capsules").send({ site }).expect(201);
  const { id, secret } = created.body.data as { id: string; secret: string };
  const auth = { authorization: `Bearer ${secret}` };
  return {
    id,
    secret,
    put: (body: object) => request(application.url).put(`/api/capsules/${id}`).set(auth).send(body),
    get: (suffix = "") => request(application.url).get(`/api/capsules/${id}${suffix}`).set(auth),
    delete: () => request(application.url).delete(`/api/capsules/${id}`).set(auth),
  };
}

describe("saved pages for any website", () => {
  it("merges changes from two devices field by field", async () => {
    const capsule = await create();
    await capsule.put({ device: device("Laptop"), fields: { "/checkout::name": "Asha", "/checkout::city": "Pune" }, route: "/checkout", scroll: { "/checkout": 0.4 } }).expect(200);
    const second = await capsule.put({ device: device("Phone"), fields: { "/checkout::city": "Mumbai", "/checkout::phone": "9876543210" }, custom: { step: 2 } }).expect(200);
    expect(second.body.data.revision).toBe(2);
    const state = (await capsule.get().expect(200)).body.data.state;
    expect(state.fields["/checkout::name"]).toMatchObject({ value: "Asha", device: "Laptop" });
    expect(state.fields["/checkout::city"]).toMatchObject({ value: "Mumbai", device: "Phone" });
    expect(state.custom.step).toMatchObject({ value: 2, device: "Phone" });
    expect(state.route).toMatchObject({ path: "/checkout", device: "Laptop" });
    expect(state.scroll["/checkout"]).toBe(0.4);
    await capsule.put({ device: device("Phone"), fields: { "/checkout::phone": null } }).expect(200);
    expect(Object.keys((await capsule.get().expect(200)).body.data.state.fields).sort()).toEqual(["/checkout::city", "/checkout::name"]);
  });

  it("reports when nothing changed since a revision", async () => {
    const capsule = await create();
    const saved = await capsule.put({ device: device("Laptop"), fields: { a: "1" } }).expect(200);
    const same = (await capsule.get(`?since=${saved.body.data.revision}`).expect(200)).body.data;
    expect(same.unchanged).toBe(true);
    const older = (await capsule.get("?since=0").expect(200)).body.data;
    expect(older.unchanged).toBe(false);
    expect(older.state.fields.a.value).toBe("1");
  });

  it("needs the secret and keeps pages apart", async () => {
    const first = await create();
    const second = await create();
    await first.put({ device: device("Laptop"), fields: { a: "private" } }).expect(200);
    await request(application.url).get(`/api/capsules/${first.id}`).expect(404);
    await request(application.url).get(`/api/capsules/${first.id}`).set("authorization", `Bearer ${second.secret}`).expect(404);
    await request(application.url).put(`/api/capsules/${first.id}`).set("authorization", "Bearer short").send({ device: device("X"), fields: { a: "x" } }).expect(404);
    await request(application.url).get("/api/capsules/not-a-uuid").set("authorization", `Bearer ${first.secret}`).expect(400);
    expect((await first.get().expect(200)).body.data.state.fields.a.value).toBe("private");
  });

  it("never accepts passwords, card numbers or codes", async () => {
    const capsule = await create();
    for (const name of ["password", "cardNumber", "card-cvv", "otp", "/pay::cvv", "userToken"]) {
      const rejected = await capsule.put({ device: device("Laptop"), fields: { [name]: "1234" } }).expect(400);
      expect(JSON.stringify(rejected.body)).toContain("never saved");
    }
    await capsule.put({ device: device("Laptop"), fields: { pincode: "411001", shipping: "express", discard: "no" } }).expect(200);
    expect(isSensitiveName("pin")).toBe(true);
    expect(isSensitiveName("pincode")).toBe(false);
    expect(isSensitiveName("billingCardNo")).toBe(true);
    expect(Object.keys((await capsule.get().expect(200)).body.data.state.fields).sort()).toEqual(["discard", "pincode", "shipping"]);
  });

  it("limits size and field count", async () => {
    const capsule = await create();
    await capsule.put({ device: device("Laptop"), fields: { big: "x".repeat(5001) } }).expect(400);
    await request(application.url).put(`/api/capsules/${capsule.id}`).set("authorization", `Bearer ${capsule.secret}`).set("content-type", "application/json").send(JSON.stringify({ device: device("Laptop"), fields: { big: "y".repeat(70_000) } })).expect(413);
    const many = (from: number, to: number) => Object.fromEntries(Array.from({ length: to - from }, (_, index) => [`f${from + index}`, "v"]));
    await capsule.put({ device: device("Laptop"), fields: many(0, 100) }).expect(200);
    await capsule.put({ device: device("Laptop"), fields: many(100, 200) }).expect(200);
    await capsule.put({ device: device("Laptop"), fields: many(200, 300) }).expect(200);
    const over = await capsule.put({ device: device("Laptop"), fields: many(300, 301) }).expect(422);
    expect(over.body.error.code).toBe("TOO_MANY_FIELDS");
    await capsule.put({ device: device("Laptop"), fields: many(0, 101) }).expect(400);
  });

  it("expires, deletes and answers cross-origin requests", async () => {
    const expired = await create();
    await expired.put({ device: device("Laptop"), fields: { a: "1" } }).expect(200);
    await application.context.database.capsule.update({ where: { id: expired.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    await expired.get().expect(404);
    expect(await application.context.database.capsule.count({ where: { id: expired.id } })).toBe(0);

    const removable = await create();
    await removable.delete().expect(204);
    await removable.get().expect(404);

    const preflight = await request(application.url).options("/api/capsules").set("origin", "https://some-other-site.example").set("access-control-request-method", "PUT").set("access-control-request-headers", "authorization,content-type").expect(204);
    expect(preflight.headers["access-control-allow-origin"]).toBe("https://some-other-site.example");
    expect(preflight.headers["access-control-allow-headers"]).toContain("authorization");
    const other = await request(application.url).get("/api/workspaces").set("origin", "https://some-other-site.example");
    expect(other.headers["access-control-allow-origin"]).toBeUndefined();
  });
});
