# Firoza Super Shop

Production-ready e-commerce ecosystem — Phase 1 built & tested locally. **Not deployed** (awaiting Prince approval).

Design: light clean purple/pink/blue gradient (Design 2). No fresh fish/meat/fruit/vegetables.
Hero carousel auto-plays (4s), dots + arrows, pauses on hover/touch, swipe on mobile.
Fully responsive (mobile/tablet/desktop) with Framer Motion scroll-in animations (`whileInView`).

## Apps (one centralized backend + MongoDB)
| App | Path | Stack | Local port |
|---|---|---|---|
| Backend API | `server/` | Express + TypeScript + Mongoose | 4000 |
| Customer website | `client/` | Next.js 14 + Tailwind + Framer Motion | 3000 |
| Admin website | `admin/` | Next.js 14 + Tailwind + Recharts | 3001 |
| Mobile app | `mobile/` | React Native + Expo | Expo |

## Run locally
```bash
# 1) Backend (needs MongoDB running, or set MONGODB_URI to Atlas)
cd server && cp .env.example .env && npm install && npm run seed && npm run dev

# 2) Customer site
cd client && npm install && npm run dev            # http://localhost:3000

# 3) Admin
cd admin && npm install && npm run dev -- -p 3001  # http://localhost:3001

# 4) Mobile (Android emulator reaches host API via 10.0.2.2:4000)
cd mobile && npm install && npx expo start
```
Set `NEXT_PUBLIC_API_URL` in client/admin if API is not `http://localhost:4000`.

## Demo accounts (seed)
- Admin: `admin@firoza.shop` / `Admin123`
- Customer: `customer@firoza.shop` / `Customer123`
- Coupons: `FIROZA200` (৳200 off ৳1500+), `WELCOME10` (10% off, max ৳300)

## What's implemented (Phase 1)
- **Auth**: email/phone + password (bcrypt), JWT (jose HS256, 7d), 6-digit OTP (5 min expiry, 60s resend cooldown, 5 attempts, hashed storage, separate `emailVerified`/`phoneVerified`), forgot/reset via OTP. Email OTP sends via **Brevo** when `BREVO_API_KEY` + `EMAIL_FROM` are set; in production without provider it returns honest 503 (never fakes delivery); in dev it returns `devOtp`. Google OAuth: redirect endpoint ready, returns 501 until `GOOGLE_CLIENT_ID/SECRET` set. SMS gateway: not configured — honest 503 in production.
- **Catalog**: 24 seeded categories, 12 brands, 26 sample products, search/filter/sort/pagination, product details + related + reviews, wishlist.
- **Guest customer panel (no user/password)**: checkout works without login — name + mobile + address only, same website + same MongoDB, guest orders land in the same `Order` collection so admin sees/manages them ("Guest (no login)" badge). `POST /api/guest/orders` (rate-limited, BD phone validation, DB price/stock, atomic reservation, coupon one-per-phone, COD Unpaid / online Pending — never fake success), `POST /api/guest/coupons/validate`, tracking `POST /api/guest/orders/track` by order number + mobile (generic 404 on mismatch, no other orders leaked). Login stays optional.
- **Cart/checkout**: server cart + local cart, coupons (percent/fixed, min order, max discount, expiry, usage limit, one-per-user), COD fully working; bKash/Nagad/Rocket/Upay/Bank selectable as Pending payment (gateway activation needs merchant credentials — never fake success).
- **Orders**: Pending→Confirmed→Processing→Packed→Shipped→Delivered / Cancelled / ReturnRequested→Returned→Refunded, status history, cancel releases reserved stock, invoice print.
- **Inventory**: physical/reserved/available (`available = physical − reserved`), atomic reservation at checkout (no oversell), release on cancel, physical deduction + sold count on delivery, stock in/out/damaged/adjustment, auditable `InventoryTx` log, low/out-of-stock admin notifications. Returns restock **only** after inspection marked resalable.
- **Admin**: KPI dashboard (sales today/total, orders, gross profit, low/out stock), default sales chart with line/bar/area switch, category sales, payment distribution pie, top products, date filters; products CRUD + stock actions; orders status/payment; categories & brands CRUD; customers, coupons, suppliers, returns APIs.
- **Customer site**: auto-play hero carousel, categories, flash sale + countdown, best sellers, imported, brands, shop with filters, product page, cart, checkout, login, register + OTP, orders.
- **Mobile**: Expo app on same API — home/search/categories, cart, COD checkout, orders, login.

## Tests
```bash
cd server && npm test   # vitest + supertest + in-memory Mongo
```
Covers: health/categories, products/search, register/OTP/login/duplicate, Google 501 honesty, cart→COD checkout stock reservation, cancel release, oversell block, admin guard/stats/stock-in, delivered deducts stock, guest order (DB price/stock, invalid phone/empty items, coupon per-phone, tracking match/mismatch, admin sees guest order).

## WhatsApp AI Agent (owner: Zakaria Islam Farhan)
Same agent powers the website chat widget (💬 bottom-right) and WhatsApp.
- Answers product details / price / stock from the live DB (rule-based search; Gemini phrasing if `GEMINI_API_KEY` set, grounded on DB facts only).
- Delivery/payment questions answered directly.
- If it cannot answer (complaint, refund, unknown): tells the customer the owner will be notified, sends the owner a WhatsApp message with the customer's question + number, and logs an admin notification.
- Owner number is read **only** from env `OWNER_WHATSAPP_NUMBER` — never hardcode/commit it.

### Setup (Meta WhatsApp Cloud API)
1. Create a Meta app at developers.facebook.com → add **WhatsApp** product → get a test/business number.
2. Copy **Phone Number ID** → env `WHATSAPP_PHONE_NUMBER_ID`; generate a permanent **access token** (System User) → env `WHATSAPP_TOKEN`.
3. Invent a verify string → env `WHATSAPP_VERIFY_TOKEN`; set owner number (country code, digits) → env `OWNER_WHATSAPP_NUMBER`.
4. In Meta app → WhatsApp → Configuration: Callback URL `https://<your-api-domain>/api/whatsapp/webhook`, Verify Token = same string, subscribe to `messages`.
5. Check `GET /api/whatsapp/status` → all `true`. Send a WhatsApp message to the shop number: "Ferrero price?" — agent replies from DB. Ask a complaint — owner gets escalation message.
6. Note: outside the 24-hour customer window, Meta requires approved template messages for owner notifications; inside the window free-form text works. No fake success: unconfigured env = agent still answers on website, escalation logged in admin notifications, WhatsApp send returns false.

## Phase 2 (needs Prince credentials/decisions)
- Deploy: Vercel (client+admin), Render/Railway (server), MongoDB Atlas — **needs approval**
- Brevo email OTP keys, SMS gateway (BD), Google OAuth client, bKash/Nagad merchant gateway, Cloudinary uploads
- Redis/BullMQ scheduled inventory scans, push notifications, Expo EAS store builds

## Update 2026-12-21 (King)
- Guest customer panel (`guest/`): no login/password, same backend+DB, COD checkout name/phone/address, order tracking by order number + mobile, WhatsApp/call, AI chat.
- Admin: product image upload (Cloudinary unsigned, base64 fallback), full product customize/edit, dark mode, loud order alarm + browser notifications, stock-out/low-stock alerts naming product, reminder system (minutes/hours) + auto stock re-reminder.
- Client/admin/guest: dark mode switch, khanti Bangla default + English toggle, fully responsive, Buy Now direct to checkout (client+guest), customer notifications for new products/offers (bell + browser), desktop-mode card fix (viewport + aspect ratio).
- AI assistant: Bengali script default, English if user writes English.
- Due/Paid slip + cost history: admin selects Due/Paid (+partial paid amount), customer printable slip (PAID/DUE, paid/due amounts), cost history paid/unpaid/due (client + guest phone tracking), admin customer ledger with totals, per-customer breakdown, paid vs due % pie/bar, sales + inventory/stock + stock in/out graphs, customer profile picture upload (Cloudinary, header/profile).
- Admin customer directory + detail (`/customers`, `/customers/[id]`): admin sees everything given at registration/checkout — name, email, phone, area, all addresses, profile picture, verified status, wishlist, order history, paid/due/unpaid summary, returns, call/WhatsApp/email buttons. Registered + guest customers, search. Password hashes, Google ids and OTPs are never exposed (whitelisted API fields, tested).
- Forgot password OTP: login page "পাসওয়ার্ড ভুলে গেছেন?" → email OTP (Brevo when `BREVO_API_KEY` + `EMAIL_FROM` set; honest 503 + WhatsApp fallback message when not configured or delivery fails, never fake success) → 6-digit code (5 min, single-use) → new password. Tested end-to-end.
- Bangla QR manual payment: admin Settings (`/settings`) uploads shop Bangla QR image (Cloudinary, base64 fallback) + account name/instructions (`Setting` key `banglaQr`, public `GET /api/settings/payment-qr`). Client+guest checkout shows QR + steps + amount when bKash/BanglaQR selected (and again after order placed); placeholder "admin will add soon" when no QR uploaded. New payment method `BanglaQR`; order stays Pending/Unpaid until admin verifies money arrived and marks Paid — no auto-Paid, no fake gateway success.
- Payment method toggles: admin Settings active/inactive switch per method (COD, bKash, BanglaQR, Nagad, Rocket, Upay, Bank), persisted in DB (`Setting` key `paymentMethods`, public `GET /api/settings/payment-methods`). Inactive methods hidden from client+guest checkout and rejected server-side at order creation; at least one method must stay active.
- Admin global search (sidebar, any page): product/order/customer; product tap opens edit form (`/products?edit=<id>`) to fix price/details fast. Orders page search box too.
- Transactional email (Brevo, `server/src/email.ts`, audit `EmailLog`): customer slip email (margin, name, items, unit price, date, total, discount) on order placed, delivered, cancelled and Paid/Due change — guest checkout takes optional email for the slip, registered uses account email. Admin audit email on new order, delivered, cancelled and payment change (anti-theft; set recipient in Admin Settings → notification email, else `ADMIN_EMAIL`/`OWNER_EMAIL`, else admin users).
- Statements: monthly at month end + yearly, emailed to admin (Asia/Dhaka, scheduler in `server/src/index.ts`, catch-up first 7 days, idempotent). Admin Settings can preview/send current month/year now; recent email records shown there.
- Owner new-order alert: WhatsApp message via Meta Cloud API when `WHATSAPP_TOKEN`+`WHATSAPP_PHONE_NUMBER_ID`+`OWNER_WHATSAPP_NUMBER` set; auto voice call only via Twilio (`TWILIO_ACCOUNT_SID`/`TWILIO_AUTH_TOKEN`/`TWILIO_FROM_NUMBER`) — without a calling API an auto phone call is not possible and is never faked. Settings shows honest status + WhatsApp/call links; admin loud alarm unchanged.
