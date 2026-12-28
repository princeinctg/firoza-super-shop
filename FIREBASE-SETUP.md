# Firoza Super Shop — Firebase (FCM) setup for closed-app notifications

Why Messenger/Facebook notifications arrive with the app closed: they use
**Firebase Cloud Messaging (FCM)** — their server sends the message to
Google, and Google's always-on Play Services connection wakes the phone
and shows the notification even when the app process is dead/swiped away.

Our app today has NO Firebase project yet, so it relies on a polling
foreground service (AlertService, 25s) + a 15-minute watchdog job.
Android/OEM battery savers (MIUI etc.) can kill that service, which is
why notifications may only arrive while the app is open. Polling is NOT
Messenger-style push. FCM is the proper fix; server sender, device-token
registration, category channels and the native service template are
ready in code. Only the owner Firebase assets below are missing.
Nothing is faked: the server reports `fcmConfigured:false` until then.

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
4. Muse then: puts google-services.json into each app build, activates
   `FirozaMessagingService` (template in `admin-mobile/native/fcm/` and
   `operator-mobile/native/fcm/`), adds Firebase Messaging AARs,
   rebuilds Admin+Operator APKs (same signing key), verifies
   `GET /api/notifications/push/status` shows `fcmConfigured:true`,
   King installs once, logs in, Allow notifications, closes/swipes app,
   test order must arrive with category sound+vibration+voice.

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
