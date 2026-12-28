# Firoza Super Shop — Firebase (FCM) setup for closed-app notifications

Why Messenger/Facebook notifications arrive with the app closed: they use
**Firebase Cloud Messaging (FCM)** — their server sends the message to
Google, and Google's always-on Play Services connection wakes the phone
and shows the notification even when the app process is dead/swiped away.

STATUS 2026-12-28: King created Firebase project `firoza-super-shop-6e309`
(Spark) with all 3 Android apps and supplied google-services.json. It is
stored OUTSIDE this public repo (`~/workspace/firoza-secrets/`) and only
generated values land in local APK builds. FirozaMessagingService is now
compiled into Admin v3.3 / Operator v3.3 / Customer v2.7 (same signing
keys); server sends DATA-only high-priority messages so the service
builds the category notification + Bangla voice in every app state.
REMAINING: server credential env (step 3 below). Until then the server
reports `fcmConfigured:false` and sends nothing; nothing is faked.
Polling AlertService + watchdog remain as fallback.

## King/owner — exact smallest steps (one time)

1. Open https://console.firebase.google.com/ with the OWNER Google
   account (Zakaria's, not a random new ID) -> Add project ->
   name `Firoza Super Shop`.
2. In the project, Add app -> Android, three times, exact package names:
   - `com.firoza.supershop.admin` (Firoza Admin)
   - `com.firoza.supershop.operator` (Firoza Operator)
   - `com.firoza.supershop` (Firoza Super Shop customer, optional)
   Download each `google-services.json` and send the files to Muse
   (file upload is fine; never paste secret contents in chat).
3. Project settings (gear) -> Service accounts -> Generate new private
   key -> download JSON. In Vercel project `firoza-api-backup` ->
   Settings -> Environment Variables add
   `FIREBASE_SERVICE_ACCOUNT_JSON` = whole JSON content (or base64),
   Production. Never paste it in chat/screenshot. Redeploy API.
4. DONE 2026-12-28: google-services values generated per package at
   build time (`scripts/fcm-android-deps.sh`, deps downloaded from
   Google Maven, nothing binary/config committed), FirozaMessagingService
   active in all 3 shells, APKs rebuilt same signing keys. After step 3,
   verify `GET /api/notifications/push/status` shows
   `fcmConfigured:true`, King installs once, logs in, Allow
   notifications, closes/swipes app, test order must arrive with
   category sound+vibration+voice.

## Already ready in code

- Server FCM HTTP v1 sender (`server/src/fcm.ts`): OAuth from
  `FIREBASE_SERVICE_ACCOUNT_JSON` env only, high priority, category
  channels `firoza_order_v4` / `firoza_reminder_v4` / `firoza_stock_v4`
  / `firoza_security_v4` / `firoza_info_v4`, voice text in data payload,
  dead-token cleanup, operator PII masking.
- Device token registration `POST /api/notifications/devices`, web bridge
  `getFcmToken()` + `registerNativeDevice()`.
- Android category channels with distinct sound/vibration, deep links,
  notification permission gate.
- Fallback until FCM: AlertService polling + watchdog job + battery
  Unrestricted guidance in Menu -> Notification.
