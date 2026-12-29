import { describe, it, expect, beforeAll, afterAll } from "vitest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { claimBugIncident } from "../src/bug-alerts";

// King 2026-12-29: same scheduler bug email repeated across hours /
// serverless instances. DB claim must allow exactly one alert per
// rolling 24h incident window.
let mongo: MongoMemoryServer;
beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
});
afterAll(async () => { await mongoose.disconnect(); await mongo.stop(); });

describe("bug incident DB dedupe", () => {
  it("same scheduler incident claims once, again after 24h", async () => {
    const input = { source: "cron", kind: "scheduler", message: "Reminder scheduler fail", detail: "boom" };
    const t0 = new Date("2026-12-28T20:00:00Z");
    expect(await claimBugIncident(input, t0)).toBe(true);
    // Next hour, another instance, different detail text: still same incident.
    expect(await claimBugIncident({ ...input, detail: "other" }, new Date("2026-12-28T21:30:00Z"))).toBe(false);
    expect(await claimBugIncident(input, new Date("2026-12-29T19:59:00Z"))).toBe(false);
    expect(await claimBugIncident(input, new Date("2026-12-29T20:00:01Z"))).toBe(true);
  });
  it("different scheduler incident claims separately", async () => {
    const t0 = new Date("2026-12-28T20:00:00Z");
    expect(await claimBugIncident(
      { source: "cron", kind: "scheduler", message: "Statement scheduler fail" }, t0)).toBe(true);
  });
});
