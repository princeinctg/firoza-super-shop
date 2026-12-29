package com.firoza.supershop;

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
            d.get("voice"), d.get("tag"));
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
        // Align with server/Admin/Operator (audit 2026-12-29): server sends
        // firoza_order_v6 + firoza_cancel_v1; customer app must create both
        // with bundled Royal Alert / Soft Descending sounds.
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
    }

    private static String channelFor(String category) {
        String c = category == null ? "" : category.toLowerCase();
        if (c.contains("cancel")) return "firoza_cancel_v1";
        if (c.equals("security") || c.equals("system")) return "firoza_security_v4";
        if (c.equals("stock") || c.equals("products")) return "firoza_stock_v4";
        if (c.equals("reminder") || c.equals("tasks")) return "firoza_reminder_v4";
        if (c.equals("orders") || c.equals("order") || c.equals("delivery")
            || c.equals("payments") || c.equals("support")) return "firoza_order_v6";
        return "firoza_info_v4";
    }

    private static String prefixFor(String channel) {
        if (channel.contains("order")) return "\uD83D\uDED2 Order: ";
        if (channel.contains("reminder")) return "\u23F0 Reminder: ";
        if (channel.contains("stock")) return "\uD83D\uDCE6 Stock: ";
        if (channel.contains("security")) return "\uD83D\uDEA8 Security/Criminal: ";
        return "\uD83D\uDD14 ";
    }

    static void showPush(Context ctx, String rawTitle, String body, String url,
                         String category, String voice, String tag) {
        try {
            if (Build.VERSION.SDK_INT >= 33
                && ctx.checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS)
                    != android.content.pm.PackageManager.PERMISSION_GRANTED) return;
            createChannels(ctx);
            String channel = channelFor(category);
            String title = rawTitle == null ? "Firoza Super Shop" : rawTitle;
            if (!title.startsWith("\uD83D") && !title.startsWith("\u23F0")
                && !title.startsWith("\uD83D\uDD14"))
                title = prefixFor(channel) + title;
            Intent intent = new Intent(ctx, MainActivity.class);
            intent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            if (url != null && url.startsWith("/") && !url.startsWith("//"))
                intent.putExtra("url", url);
            int notifId = 20000 + Math.abs(((tag == null ? title : tag) + System.currentTimeMillis() / 1000).hashCode() % 70000);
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
                .setDefaults(Notification.DEFAULT_SOUND | Notification.DEFAULT_VIBRATE)
                .setContentIntent(pi);
            if (Build.VERSION.SDK_INT < 26) b.setPriority(Notification.PRIORITY_HIGH);
            NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            Notification alert = b.build();
            // Order/security alarm repeats until dismissed/opened (King).
            if (channel.contains("order") || channel.contains("security"))
                alert.flags |= Notification.FLAG_INSISTENT;
            if (nm != null) {
                nm.notify(notifId, alert);
                if (voice != null && !voice.isEmpty()) speakVoice(ctx, voice);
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
