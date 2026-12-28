import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// King 2026-12-28: Atlas M0 max-connections alert. Mongoose default
// maxPoolSize=100 per Vercel instance blows the M0 limit (500).
const api = readFileSync(join(__dirname, "../api/index.ts"), "utf8");
const longLived = readFileSync(join(__dirname, "../src/index.ts"), "utf8");

describe("mongo pool size (Atlas M0 connection limit)", () => {
  it("serverless entry uses a tiny pool with idle close", () => {
    expect(api).toContain("maxPoolSize: 5");
    expect(api).toContain("minPoolSize: 0");
    expect(api).toContain("maxIdleTimeMS: 60_000");
    expect(api).toContain("MONGO_POOL_OPTIONS");
  });
  it("connection is cached across warm invocations", () => {
    expect(api).toContain("readyState === 1");
    expect(api).toContain("let connecting");
  });
  it("long-lived entry also caps its pool", () => {
    expect(longLived).toContain("maxPoolSize: 10");
  });
  it("no connect call relies on the default 100 pool", () => {
    expect(api).not.toMatch(/mongoose\s*\n?\s*\.connect\([^)]*serverSelectionTimeoutMS: 15000 \}\)/);
  });
});
