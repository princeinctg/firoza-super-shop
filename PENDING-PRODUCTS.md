# Pending products — Render build minutes exhausted (2026-12-24)

Seed ready in `server/src/product-seed-20261224.ts`, NOT live until next successful Render deploy (or King adds via Admin app). Stock 10, Imported unless marked Deshi, white-bg MongoDB image on seed.


> CDN images (2026-12-24): product pics stay in MongoDB `/api/images/` (source of truth + fallback), but all 4 panels now load them via owner Vercel image-optimizer CDN (`firoza-super-shop-wv57.vercel.app/_next/image`, widths 480/750/1080, onError fallback to Mongo URL). Live 36 pics cache-warmed. Pending pics get CDN automatically once seed creates them on Render deploy; first view per pic is a CDN MISS, then HIT. New admin/operator uploads stay Mongo-sourced, CDN-served the same way.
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
| 13 | Amul Milk Chocolate Smooth and Creamy | ৳130 → discount ৳100 | ❌ queued, not live, gm not visible (not invented) |
| 14 | Amul Dark Chocolate 55% Rich in Cocoa | ৳130 → discount ৳100 | ❌ queued, not live, gm not visible (not invented) |
| 15 | Foster Clark's Baking Powder 110gm | ৳210 | ❌ queued, not live |
| 16 | Foster Clark's Custard Powder 300gm | ৳460 → discount ৳400 | ❌ queued, not live, separate from 200gm (#12) |
| 17 | Cadbury Cocoa Powder 125gm | ৳550 | ❌ queued, not live |
| 18 | Koh-Kae Wasabi Flavour Coated Green Peas 100gm | ৳240 | ❌ queued, not live |
| 19 | Foster Clark's Corn Flour 200gm | ৳200 | ❌ queued, not live, 2 gallery pics (English + Arabic side) |
| 20 | Mortein 2 in 1 Mosquito & Cockroach Killer Spray | ৳425 | ❌ queued, not live, ml not visible (not invented) |
| 21 | HIT Anti Roach Gel | ৳99 | ❌ queued, not live, gm not visible (not invented) |
| 22 | Samyang Jjajang Hot Chicken Flavor Ramen 140gm | ৳170 → discount ৳150 | ❌ queued, not live, packet bottom 4.94 oz (140g) |
| 23 | Samyang Buldak Carbonara Spicy Ramen | ৳170 → discount ৳150 | ❌ queued, not live, gm not visible (not invented) |
| 24 | Mr Noodles Instant Noodles Ramen Cheese 85gm | ৳50 | ❌ queued, not live, DESHI (no Imported badge) |
| 25 | Mr Noodles Instant Noodles Ramen Carbonara 85gm | ৳50 | ❌ queued, not live, DESHI (no Imported badge) |
| 26 | GoldMark YoYo Dark Chocolate with Vanilla Cream Biscuits | ৳10 | ❌ queued, not live, DESHI (no Imported badge), stock 20, gm not visible (not invented) |
| 27 | Bakeman's Black & White Vanilla Cream Biscuit | ৳20 | ❌ queued, not live, DESHI (no Imported badge), stock 20, gm uncertain on packet bottom (not invented) |
| 28 | Bisk Club Futi Fun Chocolate Biscuit | ৳10 | ❌ queued, not live, DESHI (no Imported badge), stock 20, gm not visible (not invented), Bangla name বিস্ক ক্লাব ফুটি ফান in description |
| 29 | Mama Creamy Crunch Chocolate Flavoured Wafer Biscuit | ৳35 | ❌ queued, not live, DESHI (no Imported badge), stock 20, gm not visible (not invented) |
| 30 | Cocola Junior Champion Chocolate Cream Biscuits | ৳10 | ❌ queued, not live, DESHI (no Imported badge), stock 20, gm not visible (not invented) |
| 31 | Funtastic O'Re Cream Chocolate Cream Biscuit | ৳10 | ❌ queued, not live, DESHI (no Imported badge), stock 20, gm not visible (not invented) |

| 32 | Bisk Club Fit Masala Biscuit | ৳20 | ❌ queued, not live, DESHI (no Imported badge), stock 20, gm uncertain on packet bottom — original blurry (৬০ mone hoy) vs edited pic ৩০, not invented; Bangla name বিস্ক ক্লাব ফিট মাসালা বিস্কুট in description |

| 33 | Bisk Club Fit Milk Biscuit | ৳20 | ❌ queued, not live, DESHI (no Imported badge), stock 20, gm not visible (not invented), Bangla name বিস্ক ক্লাব ফিট মিল্ক বিস্কুট in description |

| 34 | GoldMark Chocolate Boom Biscuit Surprise Gift Inside | ৳25 | ❌ queued, not live, DESHI (no Imported badge), stock 20, gm not visible (not invented) |

| 35 | Happy Bite Strawberry Cream Biscuit 36gm | ৳10 | ❌ queued, not live, DESHI (no Imported badge), stock 20 |

| 36 | Olympic Energy Plus Biscuit 40gm | ৳10 | ❌ queued, not live, DESHI (no Imported badge), stock 20 |

| 37 | Happy Bite Orange Cream Biscuit 36gm | ৳10 | ❌ queued, not live, DESHI (no Imported badge), stock 20 |

| 38 | Dan Cake Vanilla Plain Cake 2 Slices | ৳20 | ❌ queued, not live, DESHI (no Imported badge), Bakery & Cake, stock 20 |

| 39 | Dan Cake Chocolate Plain Cake 2 Slices | ৳10 | ❌ queued, not live, DESHI (no Imported badge), Bakery & Cake, stock 20 |

| 40 | Kishwan Custard Cake Cream Filled Cake | ৳10 | ❌ queued, not live, DESHI (no Imported badge), Bakery & Cake, stock 20, gm not visible (not invented) |

| 41 | Yummy Layer Cake Vanilla | ৳10 | ❌ queued, not live, DESHI (no Imported badge), Bakery & Cake, stock 20, gm not visible (not invented) |

| 42 | Dan Cake Chocolate Layer Cake 27gm | ৳30 | ❌ queued, not live, DESHI (no Imported badge), Bakery & Cake, stock 20 |

| 43 | Haque White Chocolate Digestive Biscuit | ৳50 | ❌ queued, not live, DESHI (no Imported badge), stock 20, gm not visible (not invented) |

| 44 | Haque Chocolate Digestive Biscuit | ৳40 | ❌ queued, not live, DESHI (no Imported badge), stock 20, gm not visible (not invented) |

| 45 | Olympic Knock Wafer Biscuits Chocolate | ৳15 | ❌ queued, not live, DESHI (no Imported badge), stock 20, gm not visible (not invented) |

| 46 | Haque Mr Cookie Butter Coconut Biscuit 147gm | ৳50 | ❌ queued, not live, DESHI (no Imported badge), stock 20 |

| 47 | Haque Milk Marie Original Marie Biscuit | ৳60 | ❌ queued, not live, DESHI (no Imported badge), stock 20, gm uncertain on packet bottom (192 hote pare, sure na — not invented) |

| 48 | Ruchi Jhal Chanachur 300gm | ৳100 | ❌ queued, not live, DESHI (no Imported badge), Snacks, stock 20 |

| 49 | Ruchi Jhal Chanachur 150gm | ৳50 | ❌ queued, not live, DESHI (no Imported badge), Snacks, stock 20 |

| 50 | Ruchi Bar-B-Q Chanachur 300gm | ৳100 | ❌ queued, not live, DESHI (no Imported badge), Snacks, stock 20 |

| 51 | Radhuni Ready Mix Chuijhal Meat Masala 38gm | ৳120 | ❌ queued, not live, DESHI (no Imported badge), Spices, stock 20 |

| 52 | Radhuni Ready Mix Mejbani Beef Masala 68gm | ৳100 | ❌ queued, not live, DESHI (no Imported badge), Spices, stock 20 |

| 53 | Radhuni Ready Mix Korma Masala 30gm | ৳50 | ❌ queued, not live, DESHI (no Imported badge), Spices, stock 20 |

| 54 | Radhuni Ready Mix Chicken Masala 100gm | ৳95 | ❌ queued, not live, DESHI (no Imported badge), Spices, stock 20 |

| 55 | Radhuni Ready Mix Duck Masala 30gm | ৳60 | ❌ queued, not live, DESHI (no Imported badge), Spices, stock 20, packet bottom-e ৩৩ gram mone hoy kintu King 30gm bolse — King-er 30gm-i use kora hoise |

| 56 | Radhuni Ready Mix Kabab Masala 50gm | ৳100 | ❌ queued, not live, DESHI (no Imported badge), Spices, stock 20 |

| 57 | Radhuni Ready Mix Roast Masala 35gm | ৳65 | ❌ queued, not live, DESHI (no Imported badge), Spices, stock 20 |

| 58 | Radhuni Ready Mix Chatpati Masala 50gm | ৳50 | ❌ queued, not live, DESHI (no Imported badge), Spices, stock 20 |

Total pending: **58 products**.

Next deploy: seed runs on server start and creates only missing products (existing products are skipped untouched — admin edits/stock never reverted). Verify customer+guest after deploy, then clear this list.
