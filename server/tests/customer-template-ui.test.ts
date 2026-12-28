import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
const root = path.resolve(__dirname, "../..");
const read = (p: string) => fs.readFileSync(path.join(root, p), "utf8");

// King 2026-12-23 customer panel template idea, applied to real
// customer + guest: compact sticky header (no 360px overflow), search
// camera, 2-col mobile cards with discount top-left + floating share
// top-right, quantity+wishlist row, full-width Add/Buy (no truncation),
// details floating share/wishlist + price box, centered share bottom
// sheet (WhatsApp/Facebook/Copy tiles + link preview), toast, bottom
// nav badges. Real data/features, Bangla/EN, light default preserved.
describe("customer template UI (client + guest)", () => {
  for (const app of ["client", "guest"]) {
    it(`${app}: compact header, search camera, bottom nav badges`, () => {
      const ui = read(`${app}/src/components/ui.tsx`);
      expect(ui, app).toContain("sticky top-0");
      expect(ui, app).toContain("VisualSearchButton");
      expect(ui, app).toContain("text-[15px]"); // compact FIROZA brand
      expect(ui, app).toContain("w-9 h-9"); // compact logo
      // bottom nav cart + wishlist badges from real counts
      expect(ui, app).toContain("firoza-cart");
      expect(ui, app).toContain("wishCount > 0");
      expect(ui, app).toContain("count > 0");
    });

    it(`${app}: card discount/share, qty+wishlist, full-width actions, toast`, () => {
      const ui = read(`${app}/src/components/ui.tsx`);
      expect(ui, app).toContain("ShareButton floating");
      expect(ui, app).toContain("absolute top-2.5 right-2.5");
      expect(ui, app).toContain("absolute top-2.5 left-2.5");
      // King 2026-12-23 shop template superseded stacked full-width
      // Add/Buy with compact qty + Add row (Buy Now stays on details)
      expect(ui, app).toContain("h-11 w-[112px] shrink-0"); // 44px qty stepper (design P0/P1)
      expect(ui, app).toContain("flex-1 min-w-[76px] h-11 whitespace-nowrap grad"); // 44px Add, wraps not truncates
      expect(ui, app).not.toContain("min-w-0 truncate grad");
      expect(ui, app).toContain('role="status"'); // added toast
    });

    it(`${app}: share sheet tiles + link preview`, () => {
      const share = read(`${app}/src/components/ShareButton.tsx`);
      expect(share, app).toContain("grid grid-cols-3 gap-3");
      expect(share, app).toContain("Share Product");
      expect(share, app).toContain("Copy Link");
      expect(share, app).toContain("max-w-md");
      expect(share, app).toMatch(/wa\.me/);
      expect(share, app).toMatch(/facebook\.com\/sharer/);
      expect(share, app).toContain("{url}"); // link preview box
    });

    it(`${app}: details floating share/wishlist + price box, 2-col grids`, () => {
      const page = read(`${app}/src/app/product/[id]/page.tsx`);
      expect(page, app).toContain("absolute right-3 top-3 z-10 flex flex-col gap-2");
      expect(page, app).toContain("ShareButton floating");
      expect(page, app).toContain("bg-purple-50/80");
      expect(page, app).toContain("grid grid-cols-2");
      const shop = read(`${app}/src/app/shop/page.tsx`);
      expect(shop, app).toContain("grid grid-cols-2");
    });
  }

  it("client header: Login hidden on small phones, Sign Up compact", () => {
    const ui = read("client/src/components/ui.tsx");
    expect(ui).toContain('href="/login" className="hidden sm:inline-flex');
    expect(ui).toContain('href="/register" className="grad text-white font-black rounded-full px-3');
    // login still reachable from the mobile drawer
    expect(ui).toContain("<LogIn size={14}"); // code SVG icon, no emoji (King)
  });
});
