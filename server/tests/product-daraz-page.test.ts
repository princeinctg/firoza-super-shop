import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
const root = path.resolve(__dirname, "../..");
const read = (p: string) => fs.readFileSync(path.join(root, p), "utf8");

// King 2026-12-23: product choose korle Daraz screenshot moto hbe —
// top search/back/cart/share, sticky tabs, gallery counter/badges,
// flash banner only from a real campaign, real delivery/voucher rows,
// sticky bottom Chat | Buy Now | Add to Cart. No fake data.
describe("daraz-style product page", () => {
  it("client and guest have the full Daraz layout wired to real data", () => {
    for (const app of ["client", "guest"]) {
      const page = read(`${app}/src/app/product/[id]/page.tsx`);
      // top bar + sticky tabs
      expect(page, app).toContain("Search in Firoza Super Shop");
      expect(page, app).toContain("router.back()");
      expect(page, app).toContain("cartCount()");
      for (const tab of ['"overview"', '"ratings"', '"details"', '"recommendations"'])
        expect(page, app).toContain(tab);
      expect(page, app).toContain("sticky top-[112px] sm:top-[112px] md:top-[161px]"); // clears sticky header
      // gallery counter + badges from real data
      expect(page, app).toContain("{img + 1}/{images.length}");
      expect(page, app).toContain("FREE DELIVERY");
      expect(page, app).toContain("freeArea");
      // flash banner only when a real campaign exists
      expect(page, app).toContain("{campaign && (");
      expect(page, app).toContain("FLASH SALE");
      expect(page, app).not.toContain("1.1");
      // rating/sold + wishlist/share icons, reviews preserved
      expect(page, app).toContain("soldCount");
      expect(page, app).toContain("<WishlistButton p={p} />");
      expect(page, app).toContain("<ShareButton compact");
      expect(page, app).toContain("<ProductReviews");
      // real return/delivery/voucher rows + vouchers section
      expect(page, app).toContain('t("sevenDayReturn")');
      expect(page, app).toContain("deliveryAreas");
      expect(page, app).toContain('id="vouchers"');
      expect(page, app).toContain("firoza-pending-coupon");
      // sticky bottom Chat | Buy Now | Add to Cart
      expect(page, app).toContain("fixed inset-x-0 bottom-[calc(46px+env(safe-area-inset-bottom))] md:bottom-0"); // above bottom nav, safe-area aware
      expect(page, app).toContain("firoza-open-chat");
      expect(page, app).toContain('t("buyNow")');
      expect(page, app).toContain('t("addToCart")');
      // chat widget listens for the sticky Chat button
      expect(read(`${app}/src/components/ChatWidget.tsx`), app).toContain("firoza-open-chat");
    }
    expect(read("guest/src/app/product/[id]/page.tsx")).toContain("initialSummary={summary} guest");
  });

  it("server sends only a real published unexpired campaign + real delivery areas", () => {
    const app = read("server/src/app.ts");
    expect(app).toContain("isCampaign: true");
    expect(app).toContain('category: { $in: ["mega", "offers"] }');
    expect(app).toContain("publishAt: { $lte: now }");
    expect(app).toContain("expiresAt: { $gt: now }");
    expect(app).toContain("campaign: campaign || null");
    expect(app).toContain("deliveryAreas: await deliveryAreas()");
  });
});
