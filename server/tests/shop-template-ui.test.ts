import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
const root = path.resolve(__dirname, "../..");
const read = (p: string) => fs.readFileSync(path.join(root, p), "utf8");

// King 2026-12-23 shop template idea -> real customer + guest:
// single search bar (camera inside) + EN/BN pill in sticky header,
// slide-out drawer (real categories/account/login-signup), category
// pills, Shop count + share + sort toolbar, compact cards (floating
// share/wishlist column, qty + Add row, zero overflow), floating chat
// above 5-item bottom nav with badges, share bottom sheet.
// Default English + light preserved. Real data only, no demo products.
describe("shop template UI (client + guest)", () => {
  for (const app of ["client", "guest"]) {
    it(`${app}: single search + camera + EN/BN pill in sticky header`, () => {
      const ui = read(`${app}/src/components/ui.tsx`);
      expect(ui, app).toContain("sticky top-0");
      // exactly one search form in the header (no duplicate mobile row)
      expect(ui, app).toContain(app === "client" ? "searchResultsUrl" : "/shop?search=");
      expect(ui, app).toContain("VisualSearchButton");
      expect(ui, app).toContain("<LangToggle />");
      expect(ui, app).not.toContain("lg:hidden flex px-3 py-3"); // old 2nd search row gone
    });

    it(`${app}: slide-out drawer with real categories + account`, () => {
      const ui = read(`${app}/src/components/ui.tsx`);
      expect(ui, app).toContain("max-w-[300px]");
      expect(ui, app).toContain("-translate-x-full");
      expect(ui, app).toContain("translate-x-0");
      expect(ui, app).toContain('api("/api/categories")');
      expect(ui, app).toContain("FALLBACK_CATEGORIES");
      expect(ui, app).toContain("Main Menu");
      expect(ui, app).toContain("Account");
      expect(ui, app).toContain("/shop?flash=1");
      expect(ui, app).toContain("/shop?imported=1");
      expect(ui, app).toContain("Escape");
    });

    it(`${app}: 5-item bottom nav with badges + floating chat above it`, () => {
      const ui = read(`${app}/src/components/ui.tsx`);
      expect(ui, app).toContain("grid grid-cols-5");
      expect(ui, app).toContain("badge: count");
      expect(ui, app).toContain("badge: wishCount");
      expect(ui, app).not.toContain("grid-cols-4 text-slate-700");
      const chat = read(`${app}/src/components/ChatWidget.tsx`);
      expect(chat, app).toContain("bottom-24 md:bottom-5 right-3.5 sm:right-5"); // above 5-item bottom nav
      expect(chat, app).toContain("h-12 px-4"); // labelled Chat pill, 48px touch target
    });

    it(`${app}: compact card floating share/wishlist + qty/Add row`, () => {
      const ui = read(`${app}/src/components/ui.tsx`);
      expect(ui, app).toContain("absolute top-2.5 right-2.5 z-10 flex flex-col gap-1.5");
      expect(ui, app).toContain("<WishlistButton p={p} floating />");
      expect(ui, app).toContain("h-11 w-[112px] shrink-0"); // 44px qty stepper (design P0/P1)
      expect(ui, app).toContain("flex-1 min-w-[76px] h-11 whitespace-nowrap grad"); // 44px Add, wraps not truncates
      expect(ui, app).toContain('role="status"'); // added toast
    });

    it(`${app}: shop pills + count/share/sort toolbar, share sheet`, () => {
      const shop = read(`${app}/src/app/shop/page.tsx`);
      expect(shop, app).toContain("overflow-x-auto no-scrollbar"); // category pills
      expect(shop, app).toContain("allProducts");
      expect(shop, app).toContain("{total} {t(\"items\")}");
      expect(shop, app).toContain("<ShareButton");
      expect(shop, app).toContain('value="discount"');
      expect(shop, app).toContain("grid grid-cols-2 md:grid-cols-4");
      expect(shop, app).not.toContain("lg:grid-cols-[230px"); // sidebar gone
      const share = read(`${app}/src/components/ShareButton.tsx`);
      expect(share, app).toContain("max-w-md");
      expect(share, app).toContain("grid grid-cols-3 gap-3");
    });

    it(`${app}: default English + light preserved`, () => {
      const layout = read(`${app}/src/app/layout.tsx`);
      expect(layout, app).toContain('<html lang="en"');
      expect(layout, app).toContain("firoza-theme')==='dark'");
      expect(layout, app).not.toContain("prefers-color-scheme");
    });
  }

  it("client drawer footer: Login + Sign Up / Logout", () => {
    const ui = read("client/src/components/ui.tsx");
    expect(ui).toContain("grid grid-cols-2 gap-2.5 shrink-0");
    expect(ui).toContain('href="/login" onClick={() => setOpen(false)}');
    expect(ui).toContain('href="/register" onClick={() => setOpen(false)}');
    expect(ui).toContain("Logout");
  });

  it("guest drawer: no login/signup, guest note + track", () => {
    const ui = read("guest/src/components/ui.tsx");
    expect(ui).toContain("guestNoLogin");
    expect(ui).toContain('href="/track" onClick={() => setOpen(false)}');
    expect(ui).not.toContain('href="/register"');
  });

  it("server: discount sort for shop toolbar", () => {
    const app = read("server/src/app.ts");
    expect(app).toContain('sort === "discount"');
    expect(app).toContain("pagination: { page, limit, total");
  });
});
