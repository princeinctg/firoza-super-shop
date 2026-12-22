import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(__dirname, "../..");
const read = (p: string) => fs.readFileSync(path.join(root, p), "utf8");

// King (2026-12-22): OTP email is beautiful; wants a code copy system.
// Email apps block JavaScript, so a copy button cannot work in email —
// the reliable system is one selectable plain code line (long-press copy)
// plus paste support on the OTP input pages.
describe("OTP copy system", () => {
  it("email has one selectable plain 6-digit code line for long-press copy", () => {
    const app = read("server/src/app.ts");
    expect(app).toContain("user-select:all");
    expect(app).toContain("-webkit-user-select:all");
    expect(app).toContain("Long-press the code below to copy");
    expect(app).toContain("কপি করতে নিচের কোডে চেপে ধরুন");
    // plain code together in one text node
    expect(app).toMatch(/user-select:all[^>]*>\$\{code\}<\/div>/);
    // King: no separate digit boxes/pic — one large code line is enough
    expect(app).not.toContain("code.split(\"\")");
    expect(app).not.toContain("${digits}");
    // design kept: gradient header still present
    expect(app).toContain("linear-gradient(120deg,#6d28d9,#2563eb 55%,#db2777)");
    expect(app).toContain("মাত্র ১ মিনিটের মধ্যে ব্যবহার করুন");
  });

  it("OTP inputs accept paste of the full code (client register/login, admin login)", () => {
    for (const p of [
      "client/src/app/register/page.tsx",
      "client/src/app/login/page.tsx",
      "admin/src/app/login/page.tsx",
    ]) {
      const src = read(p);
      expect(src, p).toContain("onPaste={pasteOtp(");
      expect(src, p).toContain("clipboardData");
      expect(src, p).toContain("slice(0, 6)");
    }
  });
});
