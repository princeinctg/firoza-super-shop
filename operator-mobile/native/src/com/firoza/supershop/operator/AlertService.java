package com.firoza.supershop.operator;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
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
        if (!hasSession(c)) return;
        try {
            Intent i = new Intent(c, AlertService.class);
            if (Build.VERSION.SDK_INT >= 26) c.startForegroundService(i);
            else c.startService(i);
        } catch (Exception ignored) {}
    }
    public static void stop(Context c) {
        try { c.stopService(new Intent(c, AlertService.class)); } catch (Exception ignored) {}
    }

    @Override public IBinder onBind(Intent intent) { return null; }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        createChannels();
        Notification n = serviceNotification();
        try {
            if (Build.VERSION.SDK_INT >= 29)
                startForeground(9001, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
            else startForeground(9001, n);
        } catch (Exception e) {
            try { startForeground(9001, n); } catch (Exception ignored) {}
        }
        if (!running) {
            running = true;
            worker = new Thread(this::loop, "firoza-alert-poll");
            worker.setDaemon(true);
            worker.start();
        }
        return START_STICKY;
    }

    @Override public void onDestroy() {
        running = false;
        if (worker != null) worker.interrupt();
        super.onDestroy();
    }

    private void loop() {
        while (running) {
            try { pollOnce(); } catch (Exception ignored) {}
            try { Thread.sleep(25_000); } catch (InterruptedException e) { return; }
        }
    }

    private SharedPreferences prefs() { return getSharedPreferences("firoza", MODE_PRIVATE); }

    private void pollOnce() throws Exception {
        if (!hasSession(this)) return;
        JSONObject root = getNotifications();
        if (root == null) return;
        JSONArray data = root.optJSONArray("data");
        if (data == null) return;
        SharedPreferences p = prefs();
        Set<String> seen = new LinkedHashSet<>();
        try {
            JSONArray old = new JSONArray(p.getString("alert_seen_ids", "[]"));
            for (int i = 0; i < old.length(); i++) seen.add(old.optString(i));
        } catch (Exception ignored) {}
        boolean baselineDone = p.getBoolean("alert_baseline_done", false);
        boolean foreground = p.getBoolean("app_foreground", false);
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
            showAlert(n);
        }
    }

    private JSONObject getNotifications() throws Exception {
        for (int attempt = 0; attempt < 2; attempt++) {
            String token = prefs().getString("staff_access", "");
            HttpURLConnection c = (HttpURLConnection) new URL(API + "/api/notifications").openConnection();
            c.setConnectTimeout(15_000);
            c.setReadTimeout(25_000);
            c.setRequestProperty("Authorization", "Bearer " + token);
            c.setRequestProperty("Accept", "application/json");
            int code = c.getResponseCode();
            String body = read(code >= 400 ? c.getErrorStream() : c.getInputStream());
            c.disconnect();
            if (code == 200) return new JSONObject(body);
            if ((code == 401 || code == 403) && attempt == 0 && refreshSession()) continue;
            return null;
        }
        return null;
    }

    private boolean refreshSession() {
        String refresh = prefs().getString("staff_refresh", "");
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
            SharedPreferences.Editor e = prefs().edit()
                .putString("staff_access", token)
                .putLong("staff_session_updated", System.currentTimeMillis());
            String nextRefresh = d.optString("refreshToken", "");
            if (!nextRefresh.isEmpty()) e.putString("staff_refresh", nextRefresh);
            JSONObject user = d.optJSONObject("user");
            if (user != null && !user.optString("role", "").isEmpty())
                e.putString("staff_role", user.optString("role"));
            e.apply();
            return true;
        } catch (Exception e) { return false; }
    }

    private String read(InputStream in) throws Exception {
        if (in == null) return "";
        StringBuilder b = new StringBuilder();
        try (BufferedReader r = new BufferedReader(new InputStreamReader(in, StandardCharsets.UTF_8))) {
            String line;
            while ((line = r.readLine()) != null) b.append(line);
        }
        return b.toString();
    }

    private void createChannels() {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        NotificationChannel service = new NotificationChannel(
            SERVICE_CHANNEL, "Order alerts service", NotificationManager.IMPORTANCE_LOW);
        service.setDescription("Keeps Firoza order alerts running in the background");
        nm.createNotificationChannel(service);
        String[][] channels = {
            {"firoza_orders_v3", "Orders"}, {"firoza_delivery_v3", "Delivery"},
            {"firoza_offers_v3", "Offers"}, {"firoza_mega_v3", "Mega Deals"},
            {"firoza_products_v3", "New Products"},
            {"firoza_admin_v3", "Shop Alerts"},
            {"firoza_security_v3", "Security"}};
        for (String[] c : channels) {
            NotificationChannel ch = new NotificationChannel(c[0], c[1], NotificationManager.IMPORTANCE_HIGH);
            ch.enableVibration(true);
            ch.setVibrationPattern(new long[]{0, 700, 150, 700, 150, 1000});
            boolean loud = c[0].contains("orders") || c[0].contains("security");
            ch.setSound(RingtoneManager.getDefaultUri(loud ? RingtoneManager.TYPE_ALARM : RingtoneManager.TYPE_NOTIFICATION),
                new AudioAttributes.Builder().setUsage(loud ? AudioAttributes.USAGE_ALARM : AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build());
            nm.createNotificationChannel(ch);
        }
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

    private void showAlert(JSONObject n) {
        try {
            if (Build.VERSION.SDK_INT >= 33
                && checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS)
                    != android.content.pm.PackageManager.PERMISSION_GRANTED) return;
            String category = n.optString("category", "orders");
            String channel = "firoza_admin_v3";
            if (category.matches("orders|delivery|offers|mega|products|admin|security"))
                channel = "firoza_" + category + "_v3";
            String title = n.optString("title", "Firoza Super Shop");
            String body = n.optString("message", "");
            String url = n.optString("link", "/orders");
            Intent intent = new Intent(this, MainActivity.class);
            intent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            if (url.startsWith("/") && !url.startsWith("//")) intent.putExtra("url", url);
            String id = n.optString("_id", n.optString("id", title));
            int notifId = 10000 + Math.abs(id.hashCode() % 80000);
            PendingIntent pi = PendingIntent.getActivity(this, notifId, intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
            Notification.Builder b = Build.VERSION.SDK_INT >= 26
                ? new Notification.Builder(this, channel) : new Notification.Builder(this);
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
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            Notification alert = b.build();
            // King: new order sound+vibration must be noticed — alarm repeats
            // until the notification is dismissed/opened.
            if ("orders".equals(category) || "security".equals(category))
                alert.flags |= Notification.FLAG_INSISTENT;
            if (nm != null) nm.notify(notifId, alert);
        } catch (Exception ignored) {}
    }
}
