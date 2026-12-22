# Firoza Admin — Android App

আলাদা অ্যাডমিন Android অ্যাপ। ভেতরে লাইভ অ্যাডমিন প্যানেল
(https://firoza-super-shop-admin.onrender.com) WebView-তে চলবে — একই
backend/database, অ্যাডমিনের সব ফিচার (Dashboard, Orders, Products,
Customers, Ledger, Statement, Categories, Coupons, Reminders, Marketing,
Operators, Settings) আগের মতোই। অ্যাপের নাম **Firoza Admin**, আইকন/স্প্ল্যাশে
অ্যাডমিন লোগো (`assets/icon.png`, `assets/logo.png`, 1024×1024)।

## স্ক্রিনশট স্বাভাবিক (কোনো ব্লক নেই)

King (2026-12-23, সর্বশেষ): অ্যাডমিন প্যানেল/অ্যাপে স্ক্রিনশট **স্বাভাবিক** —
কোনো watermark, কালো overlay বা screenshot block নেই, record/alert-ও হয় না।

- এই অ্যাপে FLAG_SECURE নেই, screen-capture prevention-ও নেই।
- স্ক্রিনশট, স্ক্রিন রেকর্ডিং ও recent-apps preview স্বাভাবিকভাবে কাজ করবে।
- অপারেটর অ্যাপ/প্যানেলের watermark + black-screen নিয়ম অপরিবর্তিত আছে।

## নেভিগেশন

শুধু `firoza-super-shop-admin.onrender.com` অ্যাপের ভেতরে খুলবে।
কল/WhatsApp/ইমেইল লিংক বাইরের অ্যাপে যাবে। অন্য ওয়েবসাইটের লিংক
অ্যাপের ভেতরে খুলবে না (নিরাপত্তা)। Backend API কল (fetch) এতে আটকায় না।

## APK বানানো (সত্যি কথা: APK ফাইল এখানে বানানো হয়নি)

এই মেশিনে Java/Android SDK নেই এবং EAS লগইনও নেই, তাই **APK ফাইল এখনো
বানানো হয়নি** — এটা শুধু তৈরি প্রজেক্ট (ZIP)। APK পেতে দুই উপায়ের একটা:

### উপায় ১ — EAS cloud build (সহজ, PC লাগবে না)

1. ZIP খুলে `admin-mobile` ফোল্ডারে যান।
2. ফ্রি Expo অ্যাকাউন্ট খুলুন: https://expo.dev/signup
3. টার্মিনালে:
   ```bash
   npm install
   npx eas-cli login
   npx eas-cli build --platform android --profile preview
   ```
4. প্রথমবার EAS প্রজেক্ট তৈরি করতে বললে **Yes** দিন (projectId নিজে বসবে)।
5. Build শেষ হলে EAS একটা **APK ডাউনলোড লিংক** দেবে — মোবাইলে নামিয়ে
   install করুন (অজানা উৎস থেকে install-এর অনুমতি চাইতে পারে)।

`eas.json`-এ `preview` = installable APK, `production` = Play Store
app-bundle (`.aab`)।

### উপায় ২ — নিজের PC (Android Studio থাকলে)

```bash
npm install
npx expo prebuild --platform android
npx expo run:android --variant release
```

JDK 17 + Android SDK লাগবে।

## যাচাই

- `npm run typecheck` — TypeScript চেক।
- Install-এর পর: অ্যাডমিন লগইন, অর্ডার দেখা, ছবি আপলোড (WebView ফাইল
  পিকার), কল/WhatsApp বাটন, ব্যাক বাটন, স্ক্রিনশট স্বাভাবিক — ফোনে
  একবার করে দেখে নিন।
