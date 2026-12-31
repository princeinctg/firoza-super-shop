package com.firoza.supershop.operator;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.app.job.JobInfo;
import android.app.job.JobScheduler;
import android.content.ComponentName;
import android.os.PowerManager;
import android.os.SystemClock;
import android.speech.tts.TextToSpeech;
import java.util.Locale;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.os.Build;
import android.os.IBinder;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

// King 2026-12-26: malik phone e notification ashe na, King er phone e ashe.
// Root cause: APK permission alone created NO server push subscription and
// no FCM token exists yet, so alerts only polled while the WebView process
// was alive. Android kills that process on old/low-RAM phones when the app
// is closed/backgrounded. This foreground service is the no-Firebase fix:
// it polls the same authenticated notifications API every 25s, refreshes
// the staff session on 401, and posts real Android notifications for new
// unread staff alerts while the app is in the background.
public class AlertService extends Service {
    private static final String API = "https://firoza-api-backup.vercel.app";
    private static final String SERVICE_CHANNEL = "firoza_alert_service";
    private volatile boolean running = false;
    private Thread worker;

    public static boolean hasSession(Context c) {
        SharedPreferences p = c.getSharedPreferences("firoza", MODE_PRIVATE);
        return !p.getString("staff_access", "").isEmpty()
            || !p.getString("staff_refresh", "").isEmpty();
    }
    public static void start(Context c) {
        try { scheduleWatchdog(c); } catch (Throwable ignored) {}
        if (!hasSession(c)) return;
        try {
            Intent i = new Intent(c, AlertService.class);
            if (Build.VERSION.SDK_INT >= 26) c.startForegroundService(i);
            else c.startService(i);
        } catch (Throwable ignored) {}
    }
    public static void stop(Context c) {
        try { c.stopService(new Intent(c, AlertService.class)); } catch (Throwable ignored) {}
    }
    // King 2026-12-28: app open thakle notification ashe, closed e ashe na.
    // Android/OEM (MIUI) kills the polling foreground service on swipe-away
    // or battery saver; START_STICKY alone does not bring it back reliably.
    // A persisted periodic JobScheduler watchdog survives swipe-away and
    // reboot: it polls directly (no FGS start needed) and restarts the
    // 25s service when the platform allows.
    public static void scheduleWatchdog(Context c) {
        try {
            JobScheduler js = (JobScheduler) c.getSystemService(Context.JOB_SCHEDULER_SERVICE);
            if (js == null) return;
            JobInfo job = new JobInfo.Builder(9101, new ComponentName(c, PollJobService.class))
                .setPeriodic(15 * 60_000L)
                .setPersisted(true)
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                .build();
            js.schedule(job);
        } catch (Throwable ignored) {}
    }
    public static boolean batteryUnrestricted(Context c) {
        try {
            if (Build.VERSION.SDK_INT < 23) return true;
            PowerManager pm = (PowerManager) c.getSystemService(Context.POWER_SERVICE);
            return pm != null && pm.isIgnoringBatteryOptimizations(c.getPackageName());
        } catch (Throwable e) { return false; }
    }

    @Override public IBinder onBind(Intent intent) { return null; }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        // King 2026-12-28 delayed crash: started via startForegroundService,
        // Android kills the whole process ~5s later if startForeground()
        // never succeeds (ForegroundServiceDidNotStartInTime). Call it
        // FIRST with a minimal notification; on any failure stopSelf()
        // immediately so the shop app stays open without background alerts.
        try { createChannels(); } catch (Throwable ignored) {}
        boolean foreground = false;
        try {
            Notification n = serviceNotification();
            if (Build.VERSION.SDK_INT >= 29)
                startForeground(9001, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
            else startForeground(9001, n);
            foreground = true;
        } catch (Throwable e) {
            try { startForeground(9001, serviceNotification()); foreground = true; }
            catch (Throwable ignored) {}
        }
        if (!foreground) { running = false; stopSelf(); return START_NOT_STICKY; }
        if (!running) {
            running = true;
            worker = new Thread(this::loop, "firoza-alert-poll");
            worker.setDaemon(true);
            worker.start();
        }
        return START_STICKY;
    }

    @Override public void onTaskRemoved(Intent rootIntent) {
        // Swipe-away from recents: keep watchdog + try immediate restart.
        scheduleWatchdog(this);
        try {
            android.app.AlarmManager am = (android.app.AlarmManager) getSystemService(Context.ALARM_SERVICE);
            if (am != null) {
                Intent i = new Intent(this, RestartReceiver.class);
                PendingIntent pi = PendingIntent.getBroadcast(this, 9102, i,
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
                am.setAndAllowWhileIdle(android.app.AlarmManager.ELAPSED_REALTIME_WAKEUP,
                    SystemClock.elapsedRealtime() + 5_000, pi);
            }
        } catch (Throwable ignored) {}
        super.onTaskRemoved(rootIntent);
    }
    @Override public void onDestroy() {
        running = false;
        if (worker != null) worker.interrupt();
        super.onDestroy();
    }

    private void loop() {
        while (running) {
            try { pollOnce(); } catch (Throwable ignored) {}
            try { Thread.sleep(25_000); } catch (InterruptedException e) { return; }
        }
    }

    private static SharedPreferences prefs(Context c) { return c.getSharedPreferences("firoza", Context.MODE_PRIVATE); }

    private void pollOnce() throws Exception { pollOnce(this); }
    static void pollOnce(Context ctx) throws Exception {
        if (!hasSession(ctx)) return;
        JSONObject root = getNotifications(ctx);
        if (root == null) return;
        JSONArray data = root.optJSONArray("data");
        if (data == null) return;
        SharedPreferences p = prefs(ctx);
        Set<String> seen = new LinkedHashSet<>();
        try {
            JSONArray old = new JSONArray(p.getString("alert_seen_ids", "[]"));
            for (int i = 0; i < old.length(); i++) seen.add(old.optString(i));
        } catch (Throwable ignored) {}
        boolean baselineDone = p.getBoolean("alert_baseline_done", false);
        boolean foreground = p.getBoolean("app_foreground", false)
            && System.currentTimeMillis() - p.getLong("app_foreground_at", 0) < 70_000;
        List<JSONObject> fresh = new ArrayList<>();
        for (int i = 0; i < data.length(); i++) {
            JSONObject n = data.optJSONObject(i);
            if (n == null) continue;
            String id = n.optString("_id", n.optString("id", ""));
            if (id.isEmpty() || seen.contains(id)) continue;
            seen.add(id);
            boolean unread = !n.optBoolean("isRead", false)
                && n.optString("resolvedAt", "").isEmpty()
                && n.isNull("resolvedAt");
            if (baselineDone && !foreground && unread) fresh.add(n);
        }
        // Keep only the newest 300 ids (data is newest-first).
        List<String> ids = new ArrayList<>(seen);
        if (ids.size() > 300) ids = ids.subList(ids.size() - 300, ids.size());
        p.edit()
            .putString("alert_seen_ids", new JSONArray(ids).toString())
            .putBoolean("alert_baseline_done", true)
            .putLong("alert_last_ok", System.currentTimeMillis())
            .apply();
        int shown = 0;
        for (JSONObject n : fresh) {
            if (shown++ >= 5) break;
            showAlert(ctx, n);
        }
    }

    private static JSONObject getNotifications(Context ctx) throws Exception {
        for (int attempt = 0; attempt < 2; attempt++) {
            String token = prefs(ctx).getString("staff_access", "");
            HttpURLConnection c = (HttpURLConnection) new URL(API + "/api/notifications").openConnection();
            c.setConnectTimeout(15_000);
            c.setReadTimeout(25_000);
            c.setRequestProperty("Authorization", "Bearer " + token);
            c.setRequestProperty("Accept", "application/json");
            int code = c.getResponseCode();
            String body = read(code >= 400 ? c.getErrorStream() : c.getInputStream());
            c.disconnect();
            if (code == 200) return new JSONObject(body);
            if ((code == 401 || code == 403) && attempt == 0 && refreshSession(ctx)) continue;
            return null;
        }
        return null;
    }

    private static boolean refreshSession(Context ctx) {
        String refresh = prefs(ctx).getString("staff_refresh", "");
        if (refresh.isEmpty()) return false;
        try {
            HttpURLConnection c = (HttpURLConnection) new URL(API + "/api/auth/refresh").openConnection();
            c.setConnectTimeout(15_000);
            c.setReadTimeout(25_000);
            c.setRequestMethod("POST");
            c.setDoOutput(true);
            c.setRequestProperty("Content-Type", "application/json");
            byte[] payload = new JSONObject().put("refreshToken", refresh)
                .toString().getBytes(StandardCharsets.UTF_8);
            try (OutputStream out = c.getOutputStream()) { out.write(payload); }
            int code = c.getResponseCode();
            String body = read(code >= 400 ? c.getErrorStream() : c.getInputStream());
            c.disconnect();
            if (code != 200) return false;
            JSONObject d = new JSONObject(body);
            String token = d.optString("token", "");
            if (token.isEmpty()) return false;
            SharedPreferences.Editor e = prefs(ctx).edit()
                .putString("staff_access", token)
                .putLong("staff_session_updated", System.currentTimeMillis());
            String nextRefresh = d.optString("refreshToken", "");
            if (!nextRefresh.isEmpty()) e.putString("staff_refresh", nextRefresh);
            JSONObject user = d.optJSONObject("user");
            if (user != null && !user.optString("role", "").isEmpty())
                e.putString("staff_role", user.optString("role"));
            e.apply();
            return true;
        } catch (Throwable e) { return false; }
    }

    private static String read(InputStream in) throws Exception {
        if (in == null) return "";
        StringBuilder b = new StringBuilder();
        try (BufferedReader r = new BufferedReader(new InputStreamReader(in, StandardCharsets.UTF_8))) {
            String line;
            while ((line = r.readLine()) != null) b.append(line);
        }
        return b.toString();
    }

    private void createChannels() { createChannels(this); }
    static void createChannels(Context ctx) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        NotificationChannel service = new NotificationChannel(
            SERVICE_CHANNEL, "Order alerts service", NotificationManager.IMPORTANCE_LOW);
        service.setDescription("Keeps Firoza order alerts running in the background");
        nm.createNotificationChannel(service);
        // King 2026-12-28: category alada — Order / Reminder / Stock Out /
        // Security-Criminal / Other, prottektar alada channel naam, sound
        // ar vibration pattern, phone Settings-eo alada dekha jabe.
        Object[][] channels = {
            {"firoza_reminder_v4", "⏰ Reminder Notification", false, new long[]{0, 200, 100, 200, 100, 200}},
            {"firoza_stock_v4", "📦 Stock Out Notification", true, new long[]{0, 300, 100, 300, 100, 500}},
            {"firoza_security_v4", "🚨 Security / Criminal Alert", true, new long[]{0, 500, 150, 500, 150, 500, 150, 800}},
            {"firoza_info_v4", "🔔 Shop Notification", false, new long[]{0, 150}}};
        for (Object[] c : channels) {
            NotificationChannel ch = new NotificationChannel((String) c[0], (String) c[1], NotificationManager.IMPORTANCE_HIGH);
            ch.enableVibration(true);
            ch.setVibrationPattern((long[]) c[3]);
            boolean loud = (Boolean) c[2];
            ch.setSound(RingtoneManager.getDefaultUri(loud ? RingtoneManager.TYPE_ALARM : RingtoneManager.TYPE_NOTIFICATION),
                new AudioAttributes.Builder().setUsage(loud ? AudioAttributes.USAGE_ALARM : AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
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
    }

    private Notification serviceNotification() {
        Intent intent = new Intent(this, MainActivity.class);
        intent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent pi = PendingIntent.getActivity(this, 9001, intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification.Builder b = Build.VERSION.SDK_INT >= 26
            ? new Notification.Builder(this, SERVICE_CHANNEL) : new Notification.Builder(this);
        return b.setSmallIcon(android.R.drawable.ic_dialog_info)
            .setContentTitle("Firoza alerts on")
            .setContentText("New order notifications will arrive in the background")
            .setOngoing(true)
            .setContentIntent(pi)
            .build();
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
        if (channel.contains("order")) return "🛒 Order: ";
        if (channel.contains("reminder")) return "⏰ Reminder: ";
        if (channel.contains("stock")) return "📦 Stock: ";
        if (channel.contains("security")) return "🚨 Security/Criminal: ";
        return "🔔 ";
    }
    private static void showAlert(Context ctx, JSONObject n) {
        try {
            if (Build.VERSION.SDK_INT >= 33
                && ctx.checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS)
                    != android.content.pm.PackageManager.PERMISSION_GRANTED) return;
            String category = n.optString("category", "");
            String channel = channelFor(category, n.optString("type", ""));
            String rawTitle = n.optString("title", "Firoza Super Shop");
            String title = (rawTitle.startsWith("🛒") || rawTitle.startsWith("⏰") || rawTitle.startsWith("📦") || rawTitle.startsWith("🚨") || rawTitle.startsWith("🔔")) ? rawTitle : prefixFor(channel) + rawTitle;
            String body = n.optString("message", "");
            String url = n.optString("link", "/orders");
            Intent intent = new Intent(ctx, MainActivity.class);
            intent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            if (url.startsWith("/") && !url.startsWith("//")) intent.putExtra("url", url);
            String id = n.optString("_id", n.optString("id", title));
            int notifId = 10000 + Math.abs(id.hashCode() % 80000);
            PendingIntent pi = PendingIntent.getActivity(ctx, notifId, intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
            Notification.Builder b = Build.VERSION.SDK_INT >= 26
                ? new Notification.Builder(ctx, channel) : new Notification.Builder(ctx);
            b.setSmallIcon(android.R.drawable.ic_dialog_info)
                .setContentTitle(title)
                .setContentText(body)
                .setStyle(new Notification.BigTextStyle().bigText(body))
                .setAutoCancel(true)
                .setCategory(Notification.CATEGORY_ALARM)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .setDefaults(Notification.DEFAULT_SOUND | Notification.DEFAULT_VIBRATE)
                .setContentIntent(pi);
            if (Build.VERSION.SDK_INT < 26) b.setPriority(Notification.PRIORITY_HIGH);
            NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            Notification alert = b.build();
            // Repeat alarm sudhu new order/security — cancel/status-e
            // insistent hole web beep er sathe 2 sound eksathe baje (King).
            String type = n.optString("type", "");
            if (channel.contains("security") || type.equals("new-order")
                || type.equals("order-assigned"))
                alert.flags |= Notification.FLAG_INSISTENT;
            if (nm != null) {
                nm.notify(notifId, alert);
                String voiceChannel = (type.contains("cancel") || category.equals("cancellations")) ? "cancel"
                    : (type.contains("return") || category.equals("returns")) ? "return"
                    : (type.contains("payment") || type.contains("refund") || category.equals("payments")) ? "payment" : channel;
                new android.os.Handler(android.os.Looper.getMainLooper())
                    .postDelayed(() -> speakVoice(ctx, voiceChannel), 2800);
            }
        } catch (Throwable ignored) {}
    }

    // Category voice in background too (King: reminder voice
    // "পণ্য যুক্ত করতে হবে"). Original-pixel rule na, eta sudhu voice.
    private static TextToSpeech tts;
    private static boolean ttsReady = false;
    private static synchronized void speakVoice(Context ctx, String channel) {
        final String text = channel.equals("cancel") ? "অর্ডার বাতিল হয়েছে"
            : channel.equals("return") ? "রিটার্নের অনুরোধ এসেছে"
            : channel.equals("payment") ? ""
            : channel.contains("reminder") || channel.contains("stock")
            ? "পণ্য যুক্ত করতে হবে"
            : channel.contains("security") ? "ক্রিমিনাল পাওয়া গেছে"
            : channel.contains("order") ? "নতুন অর্ডার এসেছে" : "";
        if (text.isEmpty()) return;
        try {
            if (tts == null) {
                tts = new TextToSpeech(ctx.getApplicationContext(), status -> {
                    ttsReady = status == TextToSpeech.SUCCESS;
                    if (ttsReady) {
                        try { tts.setLanguage(new Locale("bn", "BD")); } catch (Throwable ignored) {}
                        tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, "firoza-alert");
                    }
                });
            } else if (ttsReady) {
                tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, "firoza-alert");
            }
        } catch (Throwable ignored) {}
    }
}
