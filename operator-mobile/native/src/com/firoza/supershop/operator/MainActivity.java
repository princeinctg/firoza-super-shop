package com.firoza.supershop.operator;

import android.app.Activity;
import android.Manifest;
import android.app.AlertDialog;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.os.Build;
import android.provider.Settings;
import android.webkit.JavascriptInterface;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.GeolocationPermissions;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.ProgressBar;

public class MainActivity extends Activity {
    private static final String OPERATOR_URL = "https://firoza-super-shop-1j8x.vercel.app";
    private static final String ALLOWED_HOST = "firoza-super-shop-1j8x.vercel.app";
    private WebView web;
    private ProgressBar bar;
    private long lastUpdateCheckAt = 0;
    // Screenshot-attempt alert (King: "App theke ss nisi admin kache jai na").
    // FLAG_SECURE makes the screenshot black, and Android's official
    // screenshot-detection callback (Android 14+) does NOT fire while
    // FLAG_SECURE is set — black screen and official detection cannot
    // coexist. Best-effort bridge: a screenshot toolbar / capture overlay
    // briefly steals window focus and returns. A quick focus loss+return
    // (150ms–30s) is forwarded to the web panel as blur+focus, which its
    // existing offline security queue already reports to admin (web
    // notification + push + email, retried until the server confirms),
    // only on the high-security pages. Known limit: quickly pulling the
    // notification shade and returning can look the same (false alert),
    // and some phones may not drop focus for a screenshot at all.
    private long focusLostAt = 0;
    private long suppressFocusAlertUntil = 0;

    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        // FLAG_SECURE: screenshots, screen recording, casting and the
        // recent-apps preview all show black / no protected content.
        getWindow().setFlags(WindowManager.LayoutParams.FLAG_SECURE,
                WindowManager.LayoutParams.FLAG_SECURE);

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.WHITE);
        web = new WebView(this);
        root.addView(web, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        bar = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        bar.setMax(100);
        FrameLayout.LayoutParams bp = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, 8);
        root.addView(bar, bp);
        setContentView(root);
        createNotificationChannels();
        askNotificationPermissionOnce();

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(true);
        s.setSupportZoom(false);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, true);

        web.addJavascriptInterface(new NativeBridge(), "FirozaNative");
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest req) {
                Uri u = req.getUrl();
                String scheme = u.getScheme();
                if ("tel".equals(scheme) || "sms".equals(scheme) || "mailto".equals(scheme)
                        || "wa.me".equals(u.getHost())
                        || (u.getHost() != null && u.getHost().endsWith("whatsapp.com"))) {
                    // Leaving to call/WhatsApp is normal work, not a screenshot.
                    suppressFocusAlertUntil = System.currentTimeMillis() + 60_000;
                    focusLostAt = 0;
                    try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Exception ignored) {}
                    return true;
                }
                return !ALLOWED_HOST.equals(u.getHost());
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public void onProgressChanged(WebView v, int p) {
                bar.setProgress(p);
                bar.setVisibility(p >= 100 ? android.view.View.GONE : android.view.View.VISIBLE);
            }
            @Override public void onPermissionRequest(PermissionRequest req) {
                // Camera for product photo upload inside the operator panel.
                suppressFocusAlertUntil = System.currentTimeMillis() + 60_000;
                req.grant(req.getResources());
            }
        });
        String deep = deepLinkUrl(getIntent());
        if (deep != null) web.loadUrl(deep);
        else if (saved != null) web.restoreState(saved); else web.loadUrl(OPERATOR_URL);
    }


    // ---- King notification permission/channels/deep-link -------------------
    private static final String APP_ROLE = "operator";
    private void createNotificationChannels() {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        String[][] channels = {
            {"firoza_orders", "Orders / অর্ডার"}, {"firoza_delivery", "Delivery / ডেলিভারি"},
            {"firoza_offers", "Offers / অফার"}, {"firoza_mega", "Mega Deals / ধামাকা"},
            {"firoza_products", "New Products / নতুন পণ্য"},
            {"firoza_admin", "Shop Alerts / দোকানের সতর্কতা"},
            {"firoza_security", "Security / নিরাপত্তা"}};
        for (String[] c : channels) {
            NotificationChannel ch = new NotificationChannel(c[0], c[1], NotificationManager.IMPORTANCE_HIGH);
            ch.enableVibration(true);
            ch.setVibrationPattern(new long[]{0, 500, 150, 500, 150, 800});
            ch.setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION),
                new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION).build());
            nm.createNotificationChannel(ch);
        }
    }
    private void askNotificationPermissionOnce() {
        if (Build.VERSION.SDK_INT < 33) return;
        if (checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) return;
        SharedPreferences prefs = getSharedPreferences("firoza", MODE_PRIVATE);
        if (prefs.getBoolean("notif_permission_asked", false)) return;
        prefs.edit().putBoolean("notif_permission_asked", true).apply();
        new AlertDialog.Builder(this)
            .setTitle("🔔 বিজ্ঞপ্তি চালু করুন / Enable notifications")
            .setMessage("অর্ডারের খবর অ্যাপ বন্ধ থাকলেও সঙ্গে সঙ্গে পাবেন। / Get order updates instantly, even when the app is closed.")
            .setPositiveButton("অনুমতি দিন / Allow", (d, w) ->
                requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 2001))
            .setNegativeButton("পরে / Later", null)
            .show();
    }
    public class NativeBridge {
        @JavascriptInterface public String getAppRole() { return APP_ROLE; }
        @JavascriptInterface public String getDeviceName() { return Build.MANUFACTURER + " " + Build.MODEL; }
        // Filled by FirebaseMessagingService once owner google-services.json
        // is added (see FIREBASE-SETUP.md); empty until then — never faked.
        @JavascriptInterface public String getFcmToken() {
            return getSharedPreferences("firoza", MODE_PRIVATE).getString("fcm_token", "");
        }
        @JavascriptInterface public void requestNotificationPermission() {
            runOnUiThread(() -> {
                if (Build.VERSION.SDK_INT >= 33 &&
                    checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED)
                    requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 2001);
            });
        }
        // Camera only at upload/scan time; microphone is never requested.
        @JavascriptInterface public void requestCameraPermission() {
            runOnUiThread(() -> {
                if (checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED)
                    requestPermissions(new String[]{Manifest.permission.CAMERA}, 2002);
            });
        }
        // Location only when the user taps a delivery-location action.
        @JavascriptInterface public void requestLocationPermission() {
            runOnUiThread(() -> {
                if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED)
                    requestPermissions(new String[]{Manifest.permission.ACCESS_FINE_LOCATION,
                        Manifest.permission.ACCESS_COARSE_LOCATION}, 2003);
            });
        }
        @JavascriptInterface public String getPermissionStatus() {
            return "{\"notifications\":" + (Build.VERSION.SDK_INT < 33 ||
                checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED)
                + ",\"camera\":" + (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED)
                + ",\"location\":" + (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED)
                + ",\"photos\":\"ask-every-time\"}";
        }
        @JavascriptInterface public void openAppSettings() {
            runOnUiThread(() -> {
                try {
                    Intent i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                    i.setData(Uri.parse("package:" + getPackageName()));
                    startActivity(i);
                } catch (Exception ignored) {}
            });
        }
        @JavascriptInterface public void openNotificationSettings() {
            runOnUiThread(() -> {
                try {
                    Intent i = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
                    i.putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName());
                    startActivity(i);
                } catch (Exception ignored) {}
            });
        }
    }
    private String deepLinkUrl(Intent intent) {
        if (intent == null) return null;
        String url = intent.getStringExtra("url");
        if (url == null || url.isEmpty()) return null;
        if (url.startsWith("/") && !url.startsWith("//")) return OPERATOR_URL + url;
        try {
            Uri u = Uri.parse(url);
            if ("https".equals(u.getScheme()) && ALLOWED_HOST.equals(u.getHost())) return url;
        } catch (Exception ignored) {}
        return null;
    }
    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        String url = deepLinkUrl(intent);
        if (url != null && web != null) web.loadUrl(url);
    }

    @Override protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    @Override public void onBackPressed() {
        if (web.canGoBack()) web.goBack(); else super.onBackPressed();
    }


    // King: Vercel update hole app update hobe. On every resume (throttled)
    // ask the live site for its Next.js buildId with no-store; if Vercel
    // deployed a new build, reload once so the app shows the new version
    // without reinstalling the APK. Also nudge the service worker update.
    private void checkForWebUpdate() {
        long now = System.currentTimeMillis();
        if (web == null || now - lastUpdateCheckAt < 30_000) return;
        lastUpdateCheckAt = now;
        web.evaluateJavascript(
          "(function(){try{" +
          "if(navigator.serviceWorker&&navigator.serviceWorker.getRegistration)" +
          "navigator.serviceWorker.getRegistration().then(function(r){if(r)r.update();}).catch(function(){});" +
          "var cur=(window.__NEXT_DATA__&&window.__NEXT_DATA__.buildId)||'';" +
          "fetch('/?__firoza_update='+Date.now(),{cache:'no-store',credentials:'same-origin'})" +
          ".then(function(r){return r.text();})" +
          ".then(function(h){var m=h.match(/\"buildId\":\"([^\"]+)\"/);" +
          "if(m&&cur&&m[1]!==cur)location.reload();})" +
          ".catch(function(){});" +
          "}catch(e){}})()", null);
    }
    @Override protected void onResume() {
        super.onResume();
        checkForWebUpdate();
    }

    @Override protected void onPause() {
        // App switch / screen lock: content is black meanwhile and this is
        // not a screenshot report (matches the web panel's rule).
        focusLostAt = 0;
        CookieManager.getInstance().flush();
        super.onPause();
    }

    @Override public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        long now = System.currentTimeMillis();
        if (!hasFocus) {
            if (now > suppressFocusAlertUntil) focusLostAt = now;
            return;
        }
        if (focusLostAt == 0) return;
        long awayMs = now - focusLostAt;
        focusLostAt = 0;
        if (awayMs < 150 || awayMs > 30_000 || web == null) return;
        // Forward as blur, then focus 250ms later: the web panel's
        // interrupt logic queues a security report for exactly this
        // quick-interrupt pattern on high-security pages, and ignores it
        // elsewhere. Its 20s dedupe merges this with any real web blur.
        web.evaluateJavascript(
                "window.dispatchEvent(new Event('blur'))", null);
        web.postDelayed(() -> web.evaluateJavascript(
                "window.dispatchEvent(new Event('focus'))", null), 250);
    }
}
