package com.firoza.supershop;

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
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.ProgressBar;

public class MainActivity extends Activity {
    // Temporary: owner Vercel customer deployment is stale (old clipped
    // share popover), while Render already serves the bottom-sheet fix.
    // Point back to Vercel once its production bundle contains rounded-t-3xl.
    private static final String START_URL = "https://firoza-super-shop.onrender.com";
    private static final String ALLOWED_HOST = "firoza-super-shop.onrender.com";
    private static final String API_HOST = "firoza-super-shop-server.onrender.com";
    private static final String APP_SCHEME = "firoza-customer";
    private static final int FILE_CHOOSER = 1001;
    private WebView web;
    private ProgressBar bar;
    private long lastUpdateCheckAt = 0;
    private ValueCallback<Uri[]> fileCallback;

    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.WHITE);
        web = new WebView(this);
        root.addView(web, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        bar = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        bar.setMax(100);
        root.addView(bar, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, 8));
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
        s.setAllowFileAccess(true);
        // Vercel is the live app: respect HTTP caching (HTML revalidates,
        // hashed assets cache), never serve a stale shell aggressively.
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, true);

        web.addJavascriptInterface(new NativeBridge(), "FirozaNative");
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest req) {
                Uri u = req.getUrl();
                String scheme = u.getScheme();
                String host = u.getHost();
                if ("tel".equals(scheme) || "sms".equals(scheme) || "mailto".equals(scheme)
                        || "wa.me".equals(host)
                        || (host != null && host.endsWith("whatsapp.com"))) {
                    try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Exception ignored) {}
                    return true;
                }
                // Stay inside the app for our panel and Google sign-in pages.

                // King 2026-12-24: Google blocks OAuth in WebView and the
                // API host was not allowlisted, so the Google button did
                // nothing. Open Google login in the system browser; the
                // server redirects back via customer deep link with session.
                if (API_HOST.equals(host) && u.getPath() != null
                        && u.getPath().startsWith("/api/auth/google")
                        && !u.getPath().contains("callback")) {
                    Uri.Builder b = u.buildUpon();
                    if (u.getQueryParameter("app") == null) b.appendQueryParameter("app", "customer");
                    if (u.getQueryParameter("panel") == null) b.appendQueryParameter("panel", "customer");
                    openInBrowser(b.build());
                    return true;
                }
                if ("accounts.google.com".equals(host)) { openInBrowser(u); return true; }
                return !(ALLOWED_HOST.equals(host) || "accounts.google.com".equals(host));
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public void onProgressChanged(WebView v, int p) {
                bar.setProgress(p);
                bar.setVisibility(p >= 100 ? android.view.View.GONE : android.view.View.VISIBLE);
            }
            @Override public void onPermissionRequest(PermissionRequest req) {
                // Only camera (upload/scan). Microphone/other resources denied.
                java.util.List<String> grant = new java.util.ArrayList<>();
                for (String r : req.getResources())
                    if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(r) &&
                        checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED)
                        grant.add(r);
                if (grant.isEmpty()) req.deny();
                else req.grant(grant.toArray(new String[0]));
            }
            @Override public void onGeolocationPermissionsShowPrompt(String origin,
                    GeolocationPermissions.Callback cb) {
                boolean ok = checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION)
                        == PackageManager.PERMISSION_GRANTED
                    || checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION)
                        == PackageManager.PERMISSION_GRANTED;
                if (!ok) requestPermissions(new String[]{Manifest.permission.ACCESS_FINE_LOCATION,
                    Manifest.permission.ACCESS_COARSE_LOCATION}, 2003);
                cb.invoke(origin, ok, false);
            }
            @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb,
                    FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = cb;
                try {
                    startActivityForResult(params.createIntent(), FILE_CHOOSER);
                } catch (Exception e) {
                    fileCallback = null;
                    return false;
                }
                return true;
            }
        });
        String deep = deepLinkUrl(getIntent());
        if (deep != null) web.loadUrl(deep);
        else if (saved != null) web.restoreState(saved); else web.loadUrl(START_URL);
    }


    // ---- King notification permission/channels/deep-link -------------------
    private static final String APP_ROLE = "customer";
    private void createNotificationChannels() {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        String[][] channels = {
            {"firoza_orders", "Orders"}, {"firoza_delivery", "Delivery"},
            {"firoza_offers", "Offers"}, {"firoza_mega", "Mega Deals"},
            {"firoza_products", "New Products"},
            {"firoza_admin", "Shop Alerts"},
            {"firoza_security", "Security"}};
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
            .setTitle("Live order alerts")
            .setMessage("Never miss a delivery.")
            .setPositiveButton("Allow", (d, w) ->
                requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 2001))
            .setNegativeButton("Not Now", null)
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

    private void openInBrowser(Uri u) {
        try {
            Intent i = new Intent(Intent.ACTION_VIEW, u);
            i.setPackage("com.android.chrome");
            startActivity(i);
        } catch (Exception e) {
            try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Exception ignored) {}
        }
    }
    // Deep link back from browser Google login:
    // firoza-customer://auth/google/callback#token=... or
    // firoza-customer://login?error=... -> load same path on panel site.
    private String appDeepLink(Intent intent) {
        if (intent == null || intent.getData() == null) return null;
        Uri d = intent.getData();
        if (!APP_SCHEME.equals(d.getScheme())) return null;
        String path = d.getPath() == null ? "" : d.getPath();
        String hostPart = d.getHost() == null ? "" : d.getHost();
        String full = "/" + hostPart + path;
        if (!full.startsWith("/auth/google/callback") && !full.startsWith("/login")) return null;
        StringBuilder url = new StringBuilder(START_URL).append(full);
        if (d.getQuery() != null) url.append("?").append(d.getQuery());
        if (d.getFragment() != null) url.append("#").append(d.getFragment());
        return url.toString();
    }
    private String deepLinkUrl(Intent intent) {
        String appLink = appDeepLink(intent);
        if (appLink != null) return appLink;
        if (intent == null) return null;
        String url = intent.getStringExtra("url");
        if (url == null || url.isEmpty()) return null;
        if (url.startsWith("/") && !url.startsWith("//")) return START_URL + url;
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

    @Override protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == FILE_CHOOSER && fileCallback != null) {
            Uri[] result = null;
            if (resultCode == RESULT_OK && data != null) {
                if (data.getClipData() != null) {
                    int n = data.getClipData().getItemCount();
                    result = new Uri[n];
                    for (int i = 0; i < n; i++) result[i] = data.getClipData().getItemAt(i).getUri();
                } else if (data.getData() != null) {
                    result = new Uri[]{ data.getData() };
                }
            }
            fileCallback.onReceiveValue(result);
            fileCallback = null;
        }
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
        CookieManager.getInstance().flush();
        super.onPause();
    }
}
