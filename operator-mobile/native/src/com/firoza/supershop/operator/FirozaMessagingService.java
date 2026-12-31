package com.firoza.supershop.operator;

// Firebase Cloud Messaging closed-app push (King 2026-12-28: Messenger er
// moto app bondho thakleo notification ashte hobe). Server sends DATA-only
// high-priority messages so this service always runs: it builds the
// category notification (sound+vibration channel) and speaks the Bangla
// voice text from the payload. Token is stored for the WebView bridge
// (getFcmToken -> POST /api/notifications/devices after login).
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.os.Build;
import android.speech.tts.TextToSpeech;
import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;
import java.util.Locale;
import java.util.Map;

public class FirozaMessagingService extends FirebaseMessagingService {
    @Override public void onCreate() {
        // Lazy Firebase init (FirebaseInitProvider removed for crash-safe
        // launch); guarded so a push can never crash the process.
        try { com.google.firebase.FirebaseApp.initializeApp(this); } catch (Throwable ignored) {}
        try { super.onCreate(); } catch (Throwable ignored) {}
    }

    @Override public void onNewToken(String token) {
      try {
        SharedPreferences p = getSharedPreferences("firoza", MODE_PRIVATE);
        p.edit().putString("fcm_token", token)
            .putLong("fcm_token_at", System.currentTimeMillis()).apply();
      } catch (Throwable ignored) {}
    }

    @Override public void onMessageReceived(RemoteMessage msg) {
      try {
        Map<String, String> d = msg.getData();
        String title = first(d.get("title"),
            msg.getNotification() != null ? msg.getNotification().getTitle() : null,
            "Firoza Super Shop");
        String body = first(d.get("body"),
            msg.getNotification() != null ? msg.getNotification().getBody() : null, "");
        showPush(this, title, body, d.get("url"), d.get("category"),
            d.get("voice"), d.get("tag"), d.get("type"),
            "1".equals(d.get("silent")) || "accepted".equals(d.get("alarmState"))
                || "cancelled".equals(d.get("alarmState")));
      } catch (Throwable ignored) {}
    }

    private static String first(String a, String b, String fallback) {
        if (a != null && !a.isEmpty()) return a;
        if (b != null && !b.isEmpty()) return b;
        return fallback;
    }

    // Same category channels as AlertService/MainActivity (King: Order /
    // Reminder / Stock Out / Security-Criminal / Other alada sound+vibration).
    static void createChannels(Context ctx) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        Object[][] channels = {
            {"firoza_reminder_v4", "\u23F0 Reminder Notification", false, new long[]{0, 200, 100, 200, 100, 200}},
            {"firoza_stock_v4", "\uD83D\uDCE6 Stock Out Notification", true, new long[]{0, 300, 100, 300, 100, 500}},
            {"firoza_security_v4", "\uD83D\uDEA8 Security / Criminal Alert", true, new long[]{0, 500, 150, 500, 150, 500, 150, 800}},
            {"firoza_info_v4", "\uD83D\uDD14 Shop Notification", false, new long[]{0, 150}}};
        for (Object[] c : channels) {
            NotificationChannel ch = new NotificationChannel(
                (String) c[0], (String) c[1], NotificationManager.IMPORTANCE_HIGH);
            ch.enableVibration(true);
            ch.setVibrationPattern((long[]) c[3]);
            boolean loud = (Boolean) c[2];
            ch.setSound(RingtoneManager.getDefaultUri(
                    loud ? RingtoneManager.TYPE_ALARM : RingtoneManager.TYPE_NOTIFICATION),
                new AudioAttributes.Builder()
                    .setUsage(loud ? AudioAttributes.USAGE_ALARM : AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build());
            nm.createNotificationChannel(ch);
        }
        // King 2026-12-28: notun pleasant Order/Cancel sound (Option 1
        // Royal Alert / Soft Descending), system alarm pa-pu na. Channel
        // sound immutable bole order channel v5, cancel alada channel.
        try {
            NotificationChannel orderCh = new NotificationChannel("firoza_order_v6",
                "\uD83D\uDED2 Order Notification", NotificationManager.IMPORTANCE_HIGH);
            orderCh.enableVibration(true);
            orderCh.setVibrationPattern(new long[]{0, 700, 150, 700, 150, 1000});
            orderCh.setSound(android.net.Uri.parse("android.resource://" + ctx.getPackageName() + "/raw/order_sound"),
                new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build());
            nm.createNotificationChannel(orderCh);
            NotificationChannel cancelCh = new NotificationChannel("firoza_cancel_v1",
                "\u274C Order Cancelled", NotificationManager.IMPORTANCE_HIGH);
            cancelCh.enableVibration(true);
            cancelCh.setVibrationPattern(new long[]{0, 200, 100, 200});
            cancelCh.setSound(android.net.Uri.parse("android.resource://" + ctx.getPackageName() + "/raw/cancel_sound"),
                new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build());
            nm.createNotificationChannel(cancelCh);
        } catch (Throwable ignored) {}
        NotificationChannel silent = new NotificationChannel(
            "firoza_silent_v1", "Silent updates", NotificationManager.IMPORTANCE_LOW);
        silent.setSound(null, null);
        silent.enableVibration(false);
        nm.createNotificationChannel(silent);
    }

    // Audit canonical mapping: type wins over category. Royal only
    // new/assigned; cancel Soft; return/payment/delivery/support info;
    // reminder/stock/security unchanged.
    private static String channelFor(String category, String type) {
        String c = category == null ? "" : category.toLowerCase();
        String t = type == null ? "" : type.toLowerCase();
        if (t.contains("cancel") || c.equals("cancellations")) return "firoza_cancel_v1";
        if (t.equals("new-order") || t.equals("order-assigned")) return "firoza_order_v6";
        if (t.contains("return") || c.equals("returns")) return "firoza_info_v4";
        if (t.contains("payment") || t.contains("refund") || c.equals("payments")) return "firoza_info_v4";
        if (c.equals("security") || c.equals("system") || t.contains("bug")
            || t.contains("security") || t.contains("login") || t.contains("password")
            || t.contains("face-failure") || t.contains("operator-call"))
            return "firoza_security_v4";
        if (c.equals("stock") || c.equals("products") || t.contains("stock")) return "firoza_stock_v4";
        if (c.equals("reminder") || c.equals("tasks") || t.contains("reminder")) return "firoza_reminder_v4";
        return "firoza_info_v4";
    }
    // Voice guard: an old server payload must not speak "new order" for
    // payment/delivery/support/status, nor reminder voice for assigned.
    private static String voiceFor(String category, String type, String voice) {
        String c = category == null ? "" : category.toLowerCase();
        String t = type == null ? "" : type.toLowerCase();
        if (t.contains("cancel") || c.equals("cancellations")) return "\u0985\u09B0\u09CD\u09A1\u09BE\u09B0 \u09AC\u09BE\u09A4\u09BF\u09B2 \u09B9\u09DF\u09C7\u099B\u09C7";
        if (t.equals("new-order") || t.equals("order-assigned")) return "\u09A8\u09A4\u09C1\u09A8 \u0985\u09B0\u09CD\u09A1\u09BE\u09B0 \u098F\u09B8\u09C7\u099B\u09C7";
        if (t.contains("return") || c.equals("returns"))
            return (t.contains("received") || t.contains("returned"))
                ? "\u09AA\u09A3\u09CD\u09AF \u09AB\u09C7\u09B0\u09A4 \u09AA\u09BE\u0993\u09DF\u09BE \u0997\u09C7\u099B\u09C7"
                : "\u09B0\u09BF\u099F\u09BE\u09B0\u09CD\u09A8\u09C7\u09B0 \u0985\u09A8\u09C1\u09B0\u09CB\u09A7 \u098F\u09B8\u09C7\u099B\u09C7";
        if (t.contains("payment") || t.contains("refund") || c.equals("payments")
            || c.equals("delivery") || c.equals("support") || c.equals("orders")) return "";
        return voice == null ? "" : voice;
    }

    private static String prefixFor(String channel) {
        if (channel.contains("order")) return "\uD83D\uDED2 Order: ";
        if (channel.contains("reminder")) return "\u23F0 Reminder: ";
        if (channel.contains("stock")) return "\uD83D\uDCE6 Stock: ";
        if (channel.contains("security")) return "\uD83D\uDEA8 Security/Criminal: ";
        return "\uD83D\uDD14 ";
    }

    // King 2026-12-28 double-sound fix: FCM + web alarm + AlertService
    // eksathe bajto. Ekhon ek event = ek sound: app foreground thakle web
    // alarm-i baje, FCM sudhu silent tray; silent/resolve push-e sound/
    // voice/insistent nai; eki tag 60s-e ekbar-i sound.
    private static boolean claimSound(Context ctx, String key) {
        try {
            SharedPreferences p = ctx.getSharedPreferences("firoza", Context.MODE_PRIVATE);
            long now = System.currentTimeMillis();
            String raw = p.getString("sounded_events", "");
            StringBuilder keep = new StringBuilder();
            boolean dup = false;
            for (String part : raw.split(";")) {
                int i = part.lastIndexOf('@');
                if (i <= 0) continue;
                long at = Long.parseLong(part.substring(i + 1));
                if (now - at > 60_000) continue;
                if (part.substring(0, i).equals(key)) dup = true;
                keep.append(part).append(';');
            }
            if (!dup) keep.append(key).append('@').append(now).append(';');
            p.edit().putString("sounded_events", keep.toString()).apply();
            return !dup;
        } catch (Throwable e) { return true; }
    }
    private static boolean appForeground(Context ctx) {
        try {
            SharedPreferences p = ctx.getSharedPreferences("firoza", Context.MODE_PRIVATE);
            return p.getBoolean("app_foreground", false)
                && System.currentTimeMillis() - p.getLong("app_foreground_at", 0) < 70_000;
        } catch (Throwable e) { return false; }
    }
    static void showPush(Context ctx, String rawTitle, String body, String url,
                         String category, String voice, String tag,
                         String type, boolean silent) {
        try {
            if (Build.VERSION.SDK_INT >= 33
                && ctx.checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS)
                    != android.content.pm.PackageManager.PERMISSION_GRANTED) return;
            createChannels(ctx);
            boolean foreground = appForeground(ctx);
            boolean sound = !silent && !foreground
                && claimSound(ctx, (tag == null ? rawTitle : tag) + ":" + (type == null ? "" : type));
            String channel = sound ? channelFor(category, type) : "firoza_silent_v1";
            String title = rawTitle == null ? "Firoza Super Shop" : rawTitle;
            if (!title.startsWith("\uD83D") && !title.startsWith("\u23F0")
                && !title.startsWith("\uD83D\uDD14"))
                title = prefixFor(channel) + title;
            Intent intent = new Intent(ctx, MainActivity.class);
            intent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            if (url != null && url.startsWith("/") && !url.startsWith("//"))
                intent.putExtra("url", url);
            // Stable id per tag: resolve push ringing notification-takei
            // replace kore, notun sound wala notification banai na.
            int notifId = 20000 + Math.abs((tag == null ? title : tag).hashCode() % 70000);
            PendingIntent pi = PendingIntent.getActivity(ctx, notifId, intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
            Notification.Builder b = Build.VERSION.SDK_INT >= 26
                ? new Notification.Builder(ctx, channel) : new Notification.Builder(ctx);
            b.setSmallIcon(android.R.drawable.ic_dialog_info)
                .setContentTitle(title)
                .setContentText(body == null ? "" : body)
                .setStyle(new Notification.BigTextStyle().bigText(body == null ? "" : body))
                .setAutoCancel(true)
                .setCategory(Notification.CATEGORY_ALARM)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .setDefaults(sound ? Notification.DEFAULT_SOUND | Notification.DEFAULT_VIBRATE : 0)
                .setContentIntent(pi);
            if (Build.VERSION.SDK_INT < 26) b.setPriority(Notification.PRIORITY_HIGH);
            NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            Notification alert = b.build();
            // Repeat alarm sudhu new order/security, cancel/status-e na.
            boolean repeat = sound && (channel.contains("security")
                || "new-order".equals(type) || "order-assigned".equals(type));
            if (repeat)
                alert.flags |= Notification.FLAG_INSISTENT;
            if (nm != null) {
                nm.notify(notifId, alert);
                // Voice sound er pore, overlap na.
                String effVoice = voiceFor(category, type, voice);
                if (sound && !effVoice.isEmpty())
                    new android.os.Handler(android.os.Looper.getMainLooper())
                        .postDelayed(() -> speakVoice(ctx, effVoice), 2800);
            }
        } catch (Throwable ignored) {}
    }

    private static TextToSpeech tts;
    private static boolean ttsReady = false;
    private static synchronized void speakVoice(Context ctx, String text) {
        try {
            if (tts == null) {
                tts = new TextToSpeech(ctx.getApplicationContext(), status -> {
                    ttsReady = status == TextToSpeech.SUCCESS;
                    if (ttsReady) {
                        try { tts.setLanguage(new Locale("bn", "BD")); } catch (Throwable ignored) {}
                        tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, "firoza-push");
                    }
                });
            } else if (ttsReady) {
                tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, "firoza-push");
            }
        } catch (Throwable ignored) {}
    }
}
