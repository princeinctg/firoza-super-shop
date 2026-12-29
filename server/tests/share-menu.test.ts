import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
const root = path.resolve(__dirname, "../..");
const read = (p: string) => fs.readFileSync(path.join(root, p), "utf8");

// King 2026-12-22: product share menu was clipped at the left edge on
// mobile. It must be a viewport-safe bottom sheet (portal), fully
// visible with WhatsApp / Facebook / Copy, outside-tap + Escape close.
describe("share menu bottom sheet", () => {
  it("client and guest render a portal bottom sheet, no absolute popover", () => {
    for (const app of ["client", "guest"]) {
      const share = read(`${app}/src/components/ShareButton.tsx`);
      expect(share, app).toContain("createPortal");
      expect(share, app).toContain("fixed inset-0");
      expect(share, app).toContain("inset-x-0 bottom-0");
      expect(share, app).toContain("max-w-md");
      expect(share, app).toContain("safe-area-inset-bottom");
      expect(share, app).not.toContain("absolute bottom-full");
      expect(share, app).not.toContain("w-[190px]");
      // all three options fully present + outside/Escape close
      expect(share, app).toMatch(/wa\.me/);
      expect(share, app).toMatch(/facebook\.com\/sharer/);
      expect(share, app).toMatch(/clipboard/);
      expect(share, app).toMatch(/e\.key === "Escape"|useDialog\(open/);
      expect(share, app).toContain("bg-black/50");
      expect(share, app).toContain('role="dialog"');
      // King 2026-12-23: real brand logos, not generic emoji icons
      expect(share, app).toContain("bg-[#1877F2]"); // Facebook blue + f glyph
      expect(share, app).toContain("M24 12.073");
      expect(share, app).toContain("bg-[#25D366]"); // WhatsApp green + glyph
      expect(share, app).not.toContain("📘");
      expect(share, app).not.toContain("💬");
    }
  });
});
