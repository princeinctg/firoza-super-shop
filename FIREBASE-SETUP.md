# Firoza Super Shop — Firebase (FCM) setup for closed-app notifications

Code is ready (server sender, device registration, Android channels,
permission dialog, deep links). Two owner-only pieces are missing, so
closed/terminated-app push cannot deliver until they are added. Nothing
is faked: the server reports `fcmConfigured:false` until then.

## 1. Firebase project (owner account)

1. Firebase Console → Add project (owner Google account).
2. Add three Android apps with these exact package names:
   - `com.firoza.supershop` (Firoza Super Shop)
   - `com.firoza.supershop.admin` (Firoza Admin)
   - `com.firoza.supershop.operator` (Firoza Operator)
3. Download each `google-services.json`. Keep them private; send them to
   Muse through a secure route, never paste contents in chat.

## 2. Server credential (Render)

1. Firebase Console → Project settings → Service accounts →
   Generate new private key.
2. Render → `firoza-super-shop-server` → Environment → add:
   - `FIREBASE_SERVICE_ACCOUNT_JSON` = the whole JSON file content
     (or its base64). Never paste it in chat.
3. Redeploy the server. Verify `GET /api/notifications/push/status`
   (logged in) shows `fcmConfigured:true`.

## 3. APK rebuild with Firebase

With each `google-services.json` in place, the native build adds the
Firebase Messaging AAR + `FirebaseMessagingService` (template in
`mobile/native/fcm/FirozaMessagingService.java.txt`): it stores the FCM
token in SharedPreferences `fcm_token` (the WebView bridge already
registers it with the server), shows high-priority notifications on the
`firoza_orders` / `firoza_delivery` / `firoza_offers` / `firoza_mega` /
`firoza_products` / `firoza_admin` / `firoza_security` channels, and
opens the order deep link on tap.

## Already working without Firebase

- Persistent admin/operator/customer login (rotating refresh sessions).
- Web Push (PWA/browser) for customer + staff, service-worker alerts with
  sound/vibration and deep links when the browser/site is closed.
- In-app notification bell, email and WhatsApp owner alerts.
