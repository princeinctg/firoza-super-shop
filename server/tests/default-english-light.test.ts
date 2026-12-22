import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
const root = path.resolve(__dirname, "../..");
const read = (p: string) => fs.readFileSync(path.join(root, p), "utf8");
const panels = ["client", "guest", "admin", "operator"];

// King (2026-12-23): default sob English thakbe, dark mode always thakbe na.
// First visit = English + light on every panel; Bangla/dark only when the
// user explicitly chose and saved it. Bangla toggle must remain.
describe("default English + light on all panels", () => {
  it("language state starts English, saved Bangla still applies", () => {
    for (const p of panels) {
      const i18n = read(`${p}/src/lib/i18n.tsx`);
      expect(i18n, p).toContain('useState<Lang>("en")');
      expect(i18n, p).not.toContain('useState<Lang>("bn")');
      // Bangla toggle remains available
      expect(i18n, p).toContain("বাংলা");
    }
    // client/guest getLang: only an explicitly saved "bn" yields Bangla
    for (const p of ["client", "guest"]) {
      expect(read(`${p}/src/lib/i18n.tsx`), p).toContain(
        'localStorage.getItem(KEY) === "bn" ? "bn" : "en"'
      );
    }
    // admin/operator: saved choice (en or bn) applied after mount
    for (const p of ["admin", "operator"]) {
      expect(read(`${p}/src/lib/i18n.tsx`), p).toContain(
        'if (saved === "en" || saved === "bn") setLangState(saved)'
      );
    }
  });
  it("html lang + manifest default English, boot honours saved Bangla", () => {
    for (const p of panels) {
      const layout = read(`${p}/src/app/layout.tsx`);
      expect(layout, p).toContain('<html lang="en"');
      expect(layout, p).toMatch(/'bn'\)?\?'bn':'en'/);
      expect(read(`${p}/public/manifest.webmanifest`), p).toContain('"lang": "en"');
    }
  });
  it("api message language defaults English unless Bangla saved", () => {
    expect(read("client/src/lib/api.ts")).toContain('localStorage.getItem("firoza-lang") !== "bn"');
    for (const p of ["guest", "admin", "operator"]) {
      expect(read(`${p}/src/lib/api.ts`), p).toContain(
        'localStorage.getItem("firoza-lang") === "bn" ? "bn" : "en"'
      );
    }
  });
  it("theme still light by default, dark only from saved choice", () => {
    for (const p of panels) {
      const layout = read(`${p}/src/app/layout.tsx`);
      expect(layout, p).not.toContain("prefers-color-scheme");
      expect(layout, p).toContain("localStorage.getItem('firoza-theme')==='dark'");
      expect(layout, p).toContain("style.colorScheme=d?'dark':'light'");
    }
  });
});
