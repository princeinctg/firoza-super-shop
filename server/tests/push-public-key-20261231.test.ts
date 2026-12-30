import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { generateVapidKeysLocal, validVapidPair } from "../src/push";

const root = join(__dirname, "..", "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");

describe("King 2026-12-31 push public-key 503", () => {
  it("locally generated VAPID pair is valid (65-byte pub, 32-byte priv)", () => {
    const k = generateVapidKeysLocal();
    expect(validVapidPair(k.publicKey, k.privateKey)).toBe(true);
    expect(Buffer.from(k.publicKey, "base64url")[0]).toBe(0x04);
  });
  it("missing/partial/invalid VAPID env is not a valid pair (falls through to DB)", () => {
    expect(validVapidPair("", "")).toBe(false);
    expect(validVapidPair("abc", "")).toBe(false);
    expect(validVapidPair(undefined, undefined)).toBe(false);
  });
  it("public-key read never loads web-push; only the send path does", () => {
    const s = read("server/src/push.ts");
    const getVapidBody = s.slice(s.indexOf("export async function getVapid"), s.indexOf("async function webPushReady"));
    expect(getVapidBody).not.toContain("loadWebPush");
    expect(getVapidBody).not.toContain("setVapidDetails");
    expect(s).toContain("webPushReady");
  });
});
