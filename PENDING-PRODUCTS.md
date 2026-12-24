# Pending products — Render build minutes exhausted (2026-12-24)

Seed ready in `server/src/product-seed-20261224.ts`, NOT live until next successful Render deploy (or King adds via Admin app). Stock 10, Imported, white-bg MongoDB image on seed.

| # | Product | Price | Status |
|---|---------|-------|--------|
| 1 | Kinder Joy Blue Edition with Surprise | ৳120 | ❌ queued, not live |
| 2 | Bounty Coconut Chocolate Bar 57gm | ৳150 | ❌ queued, not live |
| 3 | The Belgian Dark Chocolate Himalayan Salt 70gm | ৳750 → discount ৳580 | ❌ queued, not live |
| 4 | The Belgian 50% Dark Chocolate 70gm | ৳750 → discount ৳580 | ❌ queued, not live |
| 5 | Nestle KitKat Chocolate 12.1gm | ৳30 | ❌ queued, not live |
| 6 | Nestle KitKat Coated Wafer Chocolate 18.5gm | ৳55 (no fake discount; King said 55/55, regular price unclear) | ❌ queued, not live |
| 7 | Nestle KitKat Coated Wafer Chocolate 28.5gm | ৳75 | ❌ queued, not live |
| 8 | Sakura Alkaline Water 8.8+ pH 250ml | ৳30 | ❌ queued, not live |
| 9 | Kodomo Hair & Body Wash Mild Original 200ml | ৳590 → discount ৳480 | ❌ queued, not live |
| 10 | Johnson's Baby Cream 50gm | ৳250 | ❌ queued, not live |
| 11 | Foster Clark's Orange Jelly 80gm | ৳160 | ❌ queued, not live, 2 gallery pics (English + Arabic side) |
| 12 | Foster Clark's Custard Powder 200gm | ৳265 | ❌ queued, not live, 2 gallery pics (English + Arabic side) |

Next deploy: seed runs on server start and creates only missing products (existing products are skipped untouched — admin edits/stock never reverted). Verify customer+guest after deploy, then clear this list.
