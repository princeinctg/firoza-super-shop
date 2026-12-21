# Firoza Operator — Android App (FLAG_SECURE)

আলাদা অপারেটর Android অ্যাপ। ভেতরে লাইভ অপারেটর প্যানেল
(https://firoza-super-shop-operator.onrender.com) চলবে — একই backend/database,
অপারেটরের সব ফিচার (Orders, Products, Customers, Ledger, Categories,
Reminders, Marketing) আগের মতোই।

## স্ক্রিনশট / রেকর্ডিং সুরক্ষা (FLAG_SECURE)

- `plugins/withFlagSecure.js` — Expo config plugin; Android
  `MainActivity.onCreate`-এ native
  `window.setFlags(FLAG_SECURE, FLAG_SECURE)` বসায়। প্রথম ফ্রেম থেকেই চালু।
- `App.tsx` — `expo-screen-capture`-এর `preventScreenCaptureAsync()` runtime-এও
  চালু করে (দ্বিতীয় স্তর)।
- ফল: স্ক্রিনশট, স্ক্রিন রেকর্ডিং ও কাস্টিংয়ে **কালো স্ক্রিন** আসবে;
  recent-apps preview-তেও ভেতরের তথ্য দেখা যাবে না।
- সীমা: অন্য মোবাইল দিয়ে ছবি তোলা কোনো অ্যাপই আটকাতে পারে না — সেজন্য
  অপারেটর প্যানেলের নড়াচড়া করা ওয়াটারমার্ক (নাম + ইমেইল + সময়) রয়েছেই।
  ওয়েবসাইট/PWA-তে FLAG_SECURE কাজ করে না, শুধু এই Android অ্যাপে করে।

## APK বানানো

এই মেশিনে Java/Android SDK নেই, তাই APK এখানে বানানো যায়নি। দুই উপায়:

1. **EAS cloud build (সহজ):** Expo অ্যাকাউন্টে লগইন করে
   `npx eas build -p android --profile preview` — APK ডাউনলোড লিংক পাওয়া যাবে।
2. **নিজের PC:** Android Studio থাকলে
   `npm install && npx expo prebuild --platform android && npx expo run:android --variant release`

`eas.json`-এ preview = installable APK, production = Play Store app-bundle।
