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

---

## Tonight 2026-12-24 night — white-bg pics edited, awaiting King price/gm (36 products)

King sent these product pics on 2026-12-24 night (Deshi mode). All edited white-bg/full-scale, shown to King, images in `~/workspace/imagine_media/`. **No price given yet for any of these — do not invent price, gm/ml, or pcs.** Not in seed, not live. Add to seed/import only after King gives price (and the marked gm/ml/pcs), in the tomorrow one-batch deploy discipline (1 push, 1 deploy/project). Stock not set yet.

| # | Product | Price | Edited image (`imagine_media/`) | Status |
|---|---------|-------|--------------------------------|--------|
| 1 | Mithai Caramel Popcorn 60gm | ❓ King price baki | `media-generation-edit-this-product-photo-remove-0-af0f6ab5-47cb-4b66-96ff-a774496c17ee.webp` | ❌ pic ready, not live |
| 2 | Pran Kulfi Milk Drink 200ml | ❓ | `media-generation-edit-product-photo-remove-hand-0-5ec362d1-7b3f-4dfc-9fb6-6d2b47100ce2.webp` | ❌ pic ready, not live |
| 3 | Memory Narikel Naru 200gm | ❓ | `media-generation-edit-product-photo-remove-hand-0-eda9bd64-480a-4a6d-82b8-59142370c206.webp` | ❌ pic ready, not live |
| 4 | Marks Cookies & Cream Milk Shake 200ml | ❓ | `media-generation-edit-product-photo-remove-hand-0-a5819334-77c1-4a98-8b80-6907226f3255.webp` | ❌ pic ready, not live |
| 5 | Aarong Dairy Chocolate Milk Drink UHT 200ml | ❓ | `media-generation-edit-product-photo-remove-hand-0-2da64b82-e9e1-4a33-b9f4-4d973730c06b.webp` | ❌ pic ready, not live |
| 6 | Paragon Dairy Chocolate Milk Drink UHT 200ml | ❓ | `media-generation-edit-product-photo-remove-hand-0-3596c2b3-0a1d-4e13-9571-00351d2fa346.webp` | ❌ pic ready, not live |
| 7 | Paragon Dairy Mango Milk Drink UHT 200ml | ❓ | `media-generation-edit-product-photo-remove-hand-0-49f6647f-337e-45b6-b2e2-90945c3181e6.webp` | ❌ pic ready, not live |
| 8 | Shezan Classic Mango Fruit Drinks | ❓ price + ml baki (ml not visible, not invented) | `media-generation-edit-product-photo-remove-hand-0-2fc3eb59-77a5-4563-9c60-4785e5461775.webp` | ❌ pic ready, not live |
| 9 | Faymas Metallic HB Pencil (6 colours in pic) | ❓ 1 tar price naki 6 tar set price — King confirm baki | `media-generation-edit-product-photo-remove-glas-0-c2c5d665-44de-4bbb-8c29-f42729b46d82.webp` | ❌ pic ready, not live |
| 10 | Ruchi Peanut Bar (Roasted Peanut with Honey) 15gm | ❓ | `media-generation-edit-remove-hand-background-ru-0-8ba9cc15-2569-4d95-a5c5-889bacd18ce6.webp` | ❌ pic ready, not live |
| 11 | Hi5 Fondalo Milk Chocolate Bar | ❓ price + gm baki | `media-generation-edit-remove-hand-background-hi-0-55f17ee2-1ce7-4340-ac39-f6e7b6dbb2bc.webp` | ❌ pic ready, not live |
| 12 | SmartCare Water Boost Hydrating Cleansing Wipes 15pcs | ❓ | `media-generation-edit-remove-hand-background-sm-0-fb90582e-5b13-4911-9962-48e60c4ad6a4.webp` | ❌ pic ready, not live |
| 13 | Nur Roasted Nut | ❓ price + gm baki (gm not visible, not invented) | `media-generation-edit-remove-hand-background-gl-0-8b49fd05-9296-4a6b-9b72-3ef7fb0f49f9.webp` | ❌ pic ready, not live |
| 14 | Life Care Honey 250gm | ❓ | `media-generation-edit-remove-hand-background-li-0-59a83d02-f295-48a0-8ab4-ab0fd00e1225.webp` | ❌ pic ready, not live |
| 15 | Isabgul Bhusi / Psyllium Husk (green label jar) | ❓ price + gm baki | `media-generation-edit-remove-hand-background-ps-0-241ade6e-c624-4494-95a0-7585d382cd02.webp` | ❌ pic ready, not live |
| 16 | Life Isabgul Bhusi (Psyllium Husk) | ❓ price + gm baki | `media-generation-edit-remove-hand-background-gl-0-8b2abb2b-4254-4e31-b333-2af1eb3c4bed.webp` | ❌ pic ready, not live |
| 17 | Nandini Bhaja Kalo Jira / Jostimodhu / Amloki | ❓ price + gm baki | `media-generation-edit-remove-hand-background-na-0-63968f4f-3c55-4e5d-ba7a-debaa3270c43.webp` | ❌ pic ready, not live (King pic 2 bar pathaise, 1 product) |
| 18 | Dabur Honey 50gm | ❓ | `media-generation-edit-remove-hand-background-da-0-c777652d-0dc5-4654-8293-a94896cfcf68.webp` | ❌ pic ready, not live |
| 19 | Like Black Seed Oil 100ml | ❓ | `media-generation-edit-remove-hand-background-gl-0-10cb6bbe-e977-4a8f-ae1d-19c884a0003a.webp` | ❌ pic ready, not live |
| 20 | Garlic Pickle 200gm | ❓ | `media-generation-edit-remove-hand-background-ga-0-69ccbf3b-1ef8-411c-ac51-eaa83cd0d0b3.webp` | ❌ pic ready, not live |
| 21 | Mango Pickle 400gm | ❓ | `media-generation-edit-remove-hand-background-ma-0-bd1a7b88-29ab-4850-a5b2-f2df800f9125.webp` | ❌ pic ready, not live |
| 22 | Fenugreek Powder | ❓ price + gm baki | `media-generation-edit-remove-hand-background-gl-0-6f8c8e7f-1bfb-4549-abaf-8b6412778f9a.webp` | ❌ pic ready, not live |
| 23 | Chia Seed | ❓ price + gm baki | `media-generation-edit-remove-hand-background-ch-0-f3da6f82-730f-4e6d-b1ca-aceddd051bf4.webp` | ❌ pic ready, not live |
| 24 | Moringa Powder | ❓ price + gm baki | `media-generation-edit-remove-hand-background-mo-0-60143f37-b262-439e-9ea3-7d48ef529b96.webp` | ❌ pic ready, not live |
| 25 | Haque Romancio White Chocolate Biscuit | ❓ price + gm baki | `media-generation-edit-remove-hand-background-ha-0-93524b4b-b50f-4b28-913b-ce0594019dbb.webp` | ❌ pic ready, not live |
| 26 | Bisk Club Europa Milk Flavoured Cream Wafer Biscuits 100gm | ❓ | `media-generation-edit-remove-hand-background-bi-0-899bc8f5-db13-46f0-9b1d-9d9c7adabbf4.webp` | ❌ pic ready, not live |
| 27 | Cosco Transparent Glycerin Soap | ❓ price + gm baki | `media-generation-edit-remove-hand-background-co-0-cb5ac2d2-152b-4731-a5d6-88b33643672f.webp` | ❌ pic ready, not live |
| 28 | Dettol Original Soap 75gm | ❓ | `media-generation-edit-remove-hand-background-de-0-fbbd1c87-db37-4b3b-9e50-f7e484d24b6c.webp` | ❌ pic ready, not live |
| 29 | Dettol Aloe Vera Shower Bar 125gm | ❓ | `media-generation-edit-remove-hand-background-de-0-ae6a34e4-66c3-4158-9151-c67208f9da95.webp` | ❌ pic ready, not live |
| 30 | Dettol Neem Shower Bar 125gm | ❓ | `media-generation-edit-remove-hand-background-de-0-37db0275-89fa-47ba-bf25-b358172e50e8.webp` | ❌ pic ready, not live |
| 31 | Meril Milk Soap Bar (Milk & Beli) 100gm | ❓ | `media-generation-edit-remove-hand-background-me-0-690bf4ea-8329-460c-b3bd-f5d13ca2037c.webp` | ❌ pic ready, not live |
| 32 | Lifebuoy Total 10 Soap 150gm | ❓ | `media-generation-edit-remove-hand-background-li-0-06d847e5-5e4d-4c91-b422-1359e802d3e8.webp` | ❌ pic ready, not live |
| 33 | Lifebuoy Lemon Fresh Soap 150gm | ❓ | `media-generation-edit-remove-hand-background-li-0-585136f6-604e-40e5-ab5d-fae6f32ce7d5.webp` | ❌ pic ready, not live |
| 34 | Lifebuoy Mild Care Soap 150gm | ❓ | `media-generation-edit-remove-hand-background-gl-0-ca0f863d-92b2-4d5a-a27f-a2c822753431.webp` | ❌ pic ready, not live |
| 35 | NeoCare Wet Wipes (Incepta, baby friendly) | ❓ price + pcs baki (pcs not visible, not invented) | `media-generation-edit-remove-hand-background-ne-0-560f65b9-52a8-4e47-b82c-57e5ee422ef2.webp` | ❌ pic ready, not live |

| 36 | Sensodyne Fresh Mint Toothpaste 150gm | ❓ | `media-generation-edit-only-foreground-sensodyne-0-c8b58219-192d-4ced-8119-c3dc031c67db.webp` | ❌ pic ready, not live |

Tonight total: **36 products** pic-ready awaiting price. Combined with the 58 seed-ready above: **94 pending, 36 live** (live count unchanged until import/deploy verifies).

### Tonight add-on (Sensodyne er por) — pic ready 12, pic baki 5

- Mediplus DS Toothpaste | Oral Care | ❓ price baki | `media-generation-edit-mediplus-ds-toothpaste-bo-0-50aeadf0-0033-4c61-bac5-4ad74af6bef6.webp` | ❌ pic ready, not live
- Colgate Total Toothpaste 80gm | Oral Care | ❓ price baki | `media-generation-edit-colgate-total-80g-box-onl-0-dc013d68-2655-4ed8-9939-9ad052941193.webp` | ❌ pic ready, not live
- Dabur Meswak Toothpaste 190gm | Oral Care | ❓ price baki | `media-generation-edit-dabur-meswak-190g-box-onl-0-f1517332-fcfd-4d14-9a0f-a191c8470ab8.webp` | ❌ pic ready, not live
- Signal Cavity Fighter Toothpaste | Oral Care | ❓ price baki | `media-generation-edit-signal-cavity-fighter-box-0-d8e1ad09-3568-475e-a067-f3e0aecea848.webp` | ❌ pic ready, not live
- Kool Original After Shave Lotion 50ml | Personal Care | ❓ price baki | `media-generation-edit-kool-original-after-shave-0-127e597e-03a6-4fcb-9152-7f84668bee06.webp` | ❌ pic ready, not live
- WhitePlus Fresh Fast Whitening Mouthwash 200ml | Oral Care | ❓ price baki | `media-generation-edit-whiteplus-fresh-fast-mout-0-0d1be7d6-a6ad-4289-b270-b901ae499d77.webp` | ❌ pic ready, not live
- Floris Cherry Luxury Hand Wash 500ml | Personal Care | ❓ price baki | `media-generation-edit-floris-cherry-luxury-hand-0-d6d0381a-503d-41a2-a27d-023b3df5155c.webp` | ❌ pic ready, not live
- Millat Prickly Heat Powder | Personal Care | ❓ price baki | `media-generation-edit-millat-prickly-heat-powde-0-5807d74b-3ba4-46e2-a8fe-ed7f13d7bc53.webp` | ❌ pic ready, not live
- Gatsby WG Water Gloss Super Hair Gel | Hair Care | ❓ price baki | `media-generation-edit-gatsby-wg-water-gloss-sup-0-974d3e59-007b-4b80-b1f9-17a89368d9e1.webp` | ❌ pic ready, not live
- Gatsby WG Water Gloss Soft Hair Gel | Hair Care | ❓ price baki | `media-generation-edit-gatsby-wg-water-gloss-sof-0-869b92a9-902b-46a4-a3c2-e956075b7482.webp` | ❌ pic ready, not live
- Brylcreem Anti-Dandruff Styling Cream | Hair Care | ❓ price baki | `media-generation-edit-brylcreem-anti-dandruff-s-0-395917d8-2213-4a77-a70b-6fe719917572.webp` | ❌ pic ready, not live
- Vatika Hair Fall Control Styling Hair Cream | Hair Care | ❓ price baki | `media-generation-edit-vatika-hair-fall-control-0-46f8d313-86b5-41c5-92b4-9cdec52f739b.webp` | ❌ pic ready, not live
- Memory Badam Tofi 200gm | Snacks | ❓ price baki | ❌ pic baki, not live
- Memory Tiller Naru 200gm | Snacks | ❓ price baki | ❌ pic baki, not live
- Memory Tila Tofi 200gm | Snacks | ❓ price baki | ❌ pic baki, not live
- Glow & Lovely Re-New Bright Cream 25gm | Skin Care | ❓ price baki | ❌ pic baki, not live
- Glow & Lovely Re-New Bright Cream 47gm | Skin Care | ❓ price baki | ❌ pic baki, not live

Tonight total updated: **53 products** (48 pic-ready + 5 pic baki). Combined with 58 seed-ready: **111 pending, 36 live**.

### MRP CSV update — 2026-12-24 22:43 (King uploaded `firoza-tonight-bangladesh-mrp-ready_1_t83d.csv`)

- ✅ CSV 53 row, sob row e MRP + sale price ache (missing price **0**), sale ≤ MRP sob.
- ✅ **48 pic+price ready** — import payload ready: `tonight48-import-payload.json` (48 product, 11 category, 48 image, 42 discount, 6 price=MRP no discount, stock 10, deshi). Ager ready14 payload er superset — import sudhu tonight48, name duplicate skip.
- ❌ Pic baki **5** (price ready, payload e nai): Memory Badam Tofi 200gm ৳200→180, Memory Tiller Naru 200gm ৳200→180, Memory Tila Tofi 200gm ৳200→180, Glow & Lovely 25gm ৳110→105, Glow & Lovely 47gm ৳165→156.
- ❌ Live add hoi nai — Vercel deploy limit + Admin notification dialog block. Live ekhono **36**, pending total **111** (58 seed-ready + 53 tonight).
- Kal batch: import58 (94 verify) er por tonight48 import page/chunk diye inactive→activate, customer+guest total **142** verify (36+58+48), tarpor 5 pic-ready hole alada add.
