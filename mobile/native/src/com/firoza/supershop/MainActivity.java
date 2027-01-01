package com.firoza.supershop;

import android.app.Activity;
import android.Manifest;
import android.app.AlertDialog;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.Notification;
import android.app.PendingIntent;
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
import android.widget.LinearLayout;
import android.widget.TextView;
import android.view.Gravity;
import android.webkit.WebResourceError;

public class MainActivity extends Activity {
    // King 2026-12-25: app loads the Vercel customer panel, so Vercel
    // deploys update the app automatically. Backend API stays on Render.
    private static final String START_URL = "https://firoza-super-shop-wv57.vercel.app";
    private static final String ALLOWED_HOST = "firoza-super-shop-wv57.vercel.app";
    private static final String API_HOST = "firoza-api-backup.vercel.app";
    private static final String APP_SCHEME = "firoza-customer";
    private static final int FILE_CHOOSER = 1001;
    private WebView web;
    private ProgressBar bar;
    private LinearLayout firozaSplash;
    private long lastUpdateCheckAt = 0;
    private ValueCallback<Uri[]> fileCallback;
    private PermissionRequest pendingCameraRequest;
    private Uri cameraPhotoUri;

    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        // Record any fatal crash reason for diagnosis (King delayed-crash
        // reports); delegate to the system handler afterwards.
        try {
            final Thread.UncaughtExceptionHandler prev =
                Thread.getDefaultUncaughtExceptionHandler();
            Thread.setDefaultUncaughtExceptionHandler((t, e) -> {
                try {
                    StringBuilder sb = new StringBuilder();
                    sb.append(e == null ? "?" : e.toString());
                    if (e != null) for (StackTraceElement el : e.getStackTrace()) {
                        sb.append("\n").append(el.toString());
                        if (sb.length() > 3000) break;
                    }
                    getSharedPreferences("firoza", MODE_PRIVATE).edit()
                        .putString("last_crash", sb.toString())
                        .putLong("last_crash_at", System.currentTimeMillis()).commit();
                } catch (Throwable ignored) {}
                if (prev != null) prev.uncaughtException(t, e);
            });
        } catch (Throwable ignored) {}
        // FCM closed-app push token (King 2026-12-28): fetch on every open
        // and store for the WebView bridge; web registers it to the server
        // after login (POST /api/notifications/devices). onNewToken covers
        // rotation while the app process is alive.
        // King 2026-12-28 delayed crash: app opened, closed after a few
        // seconds. Firebase/token work now runs on a guarded background
        // thread AFTER the WebView is up; any Firebase failure (sync or
        // async) must never kill the shop app.
        new Thread(() -> { try {
            com.google.android.gms.tasks.Task<String> fcmTask = initFirebaseAndToken();
            if (fcmTask == null) return;
            fcmTask.addOnFailureListener(e -> {})
                .addOnSuccessListener(token -> {
                    if (token != null && !token.isEmpty())
                        getSharedPreferences("firoza", MODE_PRIVATE).edit()
                            .putString("fcm_token", token)
                            .putLong("fcm_token_at", System.currentTimeMillis()).apply();
                });
        } catch (Throwable ignored) {} }, "firoza-fcm-init").start();


        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.rgb(76, 29, 149));
        web = new WebView(this);
        web.setBackgroundColor(Color.WHITE);
        root.addView(web, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        bar = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        bar.setMax(100);
        root.addView(bar, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, 8));
        // King 2026-12-26: app khulle black screen load dekhaito — customer
        // app-e native splash chilo na. WebView first paint er age branded
        // purple splash dekhabe, black/white na.
        firozaSplash = new LinearLayout(this);
        firozaSplash.setOrientation(LinearLayout.VERTICAL);
        firozaSplash.setGravity(Gravity.CENTER);
        firozaSplash.setBackgroundColor(Color.rgb(76, 29, 149));
        TextView splashTitle = new TextView(this);
        splashTitle.setText("FIROZA");
        splashTitle.setTextColor(Color.WHITE);
        splashTitle.setTextSize(34);
        splashTitle.setGravity(Gravity.CENTER);
        splashTitle.setTypeface(null, android.graphics.Typeface.BOLD);
        firozaSplash.addView(splashTitle);
        TextView splashSub = new TextView(this);
        splashSub.setText("Super Shop — Loading…");
        splashSub.setTextColor(Color.WHITE);
        splashSub.setTextSize(16);
        splashSub.setGravity(Gravity.CENTER);
        firozaSplash.addView(splashSub);
        ProgressBar splashSpin = new ProgressBar(this);
        firozaSplash.addView(splashSpin);
        root.addView(firozaSplash, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(root);
        try { createNotificationChannels(); } catch (Throwable ignored) {}
        try { requireNotificationAccess(); } catch (Throwable ignored) {}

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
        web.setDownloadListener((url,ua,cd,mime,len)->{try{android.app.DownloadManager dm=(android.app.DownloadManager)getSystemService(DOWNLOAD_SERVICE);android.app.DownloadManager.Request r=new android.app.DownloadManager.Request(android.net.Uri.parse(url));r.setMimeType("application/vnd.android.package-archive");r.setNotificationVisibility(android.app.DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);r.setDestinationInExternalPublicDir(android.os.Environment.DIRECTORY_DOWNLOADS,"firoza-update.apk");dm.enqueue(r);}catch(Throwable e){try{startActivity(new android.content.Intent(android.content.Intent.ACTION_VIEW,android.net.Uri.parse(url)));}catch(Throwable ignored){}}});
        web.setWebViewClient(new WebViewClient() {
            // Android 6 (API 23) WebView only calls this String overload;
            // without it every link (incl. Google) stayed/broke in WebView.
            @SuppressWarnings("deprecation")
            @Override public boolean shouldOverrideUrlLoading(WebView v, String url) {
                Uri u = Uri.parse(url == null ? "" : url);
                String scheme = u.getScheme(); String host = u.getHost();
                if (APP_SCHEME.equals(scheme)) {
                    Intent di = new Intent(); di.setData(u);
                    String dl = appDeepLink(di);
                    if (dl != null) v.loadUrl(dl);
                    return true;
                }
                if (APP_SCHEME.equals(scheme)) {
                    Intent di = new Intent(); di.setData(u);
                    String dl = appDeepLink(di);
                    if (dl != null) v.loadUrl(dl);
                    return true;
                }
                if ("tel".equals(scheme) || "sms".equals(scheme) || "mailto".equals(scheme)
                        || "wa.me".equals(host)
                        || (host != null && host.endsWith("whatsapp.com"))) {
                    try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Throwable ignored) {}
                    return true;
                }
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
                if (ALLOWED_HOST.equals(host)) return false;
                if ("https".equals(scheme) || "http".equals(scheme)) { openInBrowser(u); return true; }
                return true;
            }
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest req) {
                Uri u = req.getUrl();
                String scheme = u.getScheme();
                String host = u.getHost();
                if ("tel".equals(scheme) || "sms".equals(scheme) || "mailto".equals(scheme)
                        || "wa.me".equals(host)
                        || (host != null && host.endsWith("whatsapp.com"))) {
                    try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Throwable ignored) {}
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
                if (ALLOWED_HOST.equals(host)) return false;
                if ("https".equals(scheme) || "http".equals(scheme)) { openInBrowser(u); return true; }
                return true;
            }
            @Override public boolean onRenderProcessGone(WebView v, android.webkit.RenderProcessGoneDetail detail) {
                // Renderer died (OOM/old WebView): keep the app alive.
                try { if (firozaSplash != null) firozaSplash.setVisibility(android.view.View.VISIBLE); } catch (Throwable ignored) {}
                try { v.loadUrl(START_URL); } catch (Throwable ignored) {}
                return true;
            }
            @Override public void onPageFinished(WebView v, String url) {
                if (firozaSplash != null) firozaSplash.setVisibility(android.view.View.GONE);
            }
            @Override public void onReceivedError(WebView v, WebResourceRequest req, WebResourceError err) {
                if (req != null && req.isForMainFrame() && firozaSplash != null) {
                    firozaSplash.setVisibility(android.view.View.VISIBLE);
                    if (firozaSplash.getChildCount() > 1 && firozaSplash.getChildAt(1) instanceof TextView)
                        ((TextView) firozaSplash.getChildAt(1)).setText("Internet slow / no connection — app bondho kore abar khulo");
                }
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public void onProgressChanged(WebView v, int p) {
                bar.setProgress(p);
                bar.setVisibility(p >= 100 ? android.view.View.GONE : android.view.View.VISIBLE);
                if (p >= 90 && firozaSplash != null) firozaSplash.setVisibility(android.view.View.GONE);
            }
            @Override public void onPermissionRequest(PermissionRequest req) {
                // King 2026-12-29: "App permission khuje na je??" — voice
                // order mic prompt never appeared: manifest had no
                // RECORD_AUDIO and this handler denied audio outright.
                // Now camera AND microphone ask Android first, then
                // grant only the resources the user allowed.
                boolean wantsMedia = false;
                for (String r : req.getResources())
                    if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(r)
                            || PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(r)) wantsMedia = true;
                if (!wantsMedia) { req.deny(); return; }
                if (!requestMissingMediaPermissions(req)) grantGrantedMedia(req);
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
                cameraPhotoUri = null;
                try {
                    // King 2026-12-24 bug: review "Take photo" opened nothing.
                    // FileChooserParams.createIntent() ignores capture= and
                    // only builds a document picker, so the camera never
                    // opened. Handle capture ourselves with the camera app
                    // (no CAMERA permission needed for ACTION_IMAGE_CAPTURE).
                    if (params.isCaptureEnabled()) {
                        java.io.File dir = new java.io.File(getCacheDir(), "camera");
                        if (!dir.exists()) dir.mkdirs();
                        String name = "photo-" + System.currentTimeMillis() + ".jpg";
                        java.io.File out = new java.io.File(dir, name);
                        cameraPhotoUri = new Uri.Builder().scheme("content")
                            .authority("com.firoza.supershop.fileprovider")
                            .appendPath(name).build();
                        Intent cam = new Intent(android.provider.MediaStore.ACTION_IMAGE_CAPTURE);
                        cam.putExtra(android.provider.MediaStore.EXTRA_OUTPUT, cameraPhotoUri);
                        cam.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                            | Intent.FLAG_GRANT_READ_URI_PERMISSION);
                        for (android.content.pm.ResolveInfo ri :
                                getPackageManager().queryIntentActivities(cam, 0)) {
                            grantUriPermission(ri.activityInfo.packageName, cameraPhotoUri,
                                Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                                | Intent.FLAG_GRANT_READ_URI_PERMISSION);
                        }
                        startActivityForResult(cam, FILE_CHOOSER);
                    } else {
                        // Gallery: plain image picker. Specific mime lists
                        // (png/jpeg/webp) greyed out real photos on some
                        // phones; image/* always opens the photo picker.
                        Intent pick = new Intent(Intent.ACTION_GET_CONTENT);
                        pick.setType("image/*");
                        pick.addCategory(Intent.CATEGORY_OPENABLE);
                        if (params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE)
                            pick.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                        startActivityForResult(
                            Intent.createChooser(pick, "Choose photo"), FILE_CHOOSER);
                    }
                } catch (Throwable e) {
                    // Camera app missing/blocked: fall back to gallery so
                    // the tap never does nothing.
                    try {
                        cameraPhotoUri = null;
                        Intent pick = new Intent(Intent.ACTION_GET_CONTENT);
                        pick.setType("image/*");
                        pick.addCategory(Intent.CATEGORY_OPENABLE);
                        startActivityForResult(
                            Intent.createChooser(pick, "Choose photo"), FILE_CHOOSER);
                    } catch (Throwable e2) {
                        if (fileCallback != null) fileCallback.onReceiveValue(null);
                        fileCallback = null;
                        return false;
                    }
                }
                return true;
            }
        });
        String deep = deepLinkUrl(getIntent());
        if (deep != null) web.loadUrl(deep);
        else web.loadUrl(START_URL); // never restore stale external/Google URL on launch
    }


    // ---- King notification permission/channels/deep-link -------------------
    private static final String APP_ROLE = "customer";
    // Keep in sync with build-apk.sh --version-name; web reads it via
    // the bridge instead of hardcoding a drifting label.
    private static final String APP_VERSION = "3.5";
    private void createNotificationChannels() {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        // Audit: customer updates are light info, cancel is Soft —
        // the old shared heavy pattern made payment/delivery/support
        // feel like a new-order alarm. firoza_info_v4 / firoza_cancel_v1
        // match the FCM service channels (same ids/patterns/sounds).
        Object[][] channels = {
            {"firoza_info_v4", "Shop Notification", new long[]{0, 150}},
            {"firoza_offers", "Offers", new long[]{0, 150}},
            {"firoza_mega", "Mega Deals", new long[]{0, 150}},
            {"firoza_products", "New Products", new long[]{0, 150}},
            {"firoza_security", "Security", new long[]{0, 500, 150, 500, 150, 800}}};
        for (Object[] c : channels) {
            NotificationChannel ch = new NotificationChannel((String) c[0], (String) c[1], NotificationManager.IMPORTANCE_HIGH);
            ch.enableVibration(true);
            ch.setVibrationPattern((long[]) c[2]);
            ch.setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION),
                new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION).build());
            nm.createNotificationChannel(ch);
        }
        try {
            NotificationChannel cancelCh = new NotificationChannel("firoza_cancel_v1",
                "Order Cancelled", NotificationManager.IMPORTANCE_HIGH);
            cancelCh.enableVibration(true);
            cancelCh.setVibrationPattern(new long[]{0, 200, 100, 200});
            cancelCh.setSound(android.net.Uri.parse("android.resource://" + getPackageName() + "/raw/cancel_sound"),
                new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build());
            nm.createNotificationChannel(cancelCh);
        } catch (Throwable ignored) {}
    }
    // King 2026-12-24: "App down korle access must deta hbe" — notification
    // access is mandatory. Non-cancelable gate on every open until granted;
    // denying re-shows it with Open Settings. Android still lets the user
    // deny in the system dialog; the app cannot force OS permission.
    private boolean notifGateShowing = false;
    private void requireNotificationAccess() {
        if (Build.VERSION.SDK_INT < 33) return;
        if (checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) return;
        if (notifGateShowing) return;
        notifGateShowing = true;
        new AlertDialog.Builder(this)
            .setTitle("Allow notifications")
            .setMessage("Notification access must be allowed to use this app. Order and delivery alerts will come here.")
            .setCancelable(false)
            .setPositiveButton("Allow", (d, w) -> {
                notifGateShowing = false;
                requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 2001);
            })
            .setNegativeButton("Open Settings", (d, w) -> {
                notifGateShowing = false;
                try {
                    Intent i = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
                    i.putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName());
                    startActivity(i);
                } catch (Throwable ignored) {}
            })
            .show();
    }
    // Grant WebView media resources whose Android permission is held.
    private void grantGrantedMedia(PermissionRequest req) {
        java.util.ArrayList<String> granted = new java.util.ArrayList<>();
        for (String r : req.getResources()) {
            if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(r)
                    && checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED)
                granted.add(r);
            if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(r)
                    && checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED)
                granted.add(r);
        }
        if (granted.isEmpty()) req.deny();
        else req.grant(granted.toArray(new String[0]));
    }
    // Ask Android for missing CAMERA/RECORD_AUDIO; true if prompt shown.
    private boolean requestMissingMediaPermissions(PermissionRequest req) {
        java.util.ArrayList<String> missing = new java.util.ArrayList<>();
        for (String r : req.getResources()) {
            if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(r)
                    && checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED
                    && !missing.contains(Manifest.permission.CAMERA))
                missing.add(Manifest.permission.CAMERA);
            if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(r)
                    && checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED
                    && !missing.contains(Manifest.permission.RECORD_AUDIO))
                missing.add(Manifest.permission.RECORD_AUDIO);
        }
        if (missing.isEmpty()) return false;
        if (pendingCameraRequest != null) pendingCameraRequest.deny();
        pendingCameraRequest = req;
        requestPermissions(missing.toArray(new String[0]), 2002);
        return true;
    }
    @Override public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == 2001) requireNotificationAccess(); // denied -> gate again
        if (requestCode == 2002 && pendingCameraRequest != null) {
            PermissionRequest req = pendingCameraRequest;
            pendingCameraRequest = null;
            grantGrantedMedia(req);
        }
    }
    // Real Android notification from in-app polling while the app process
    // is alive (WebView has no Web Push; closed-app needs owner Firebase).
    public void showNativeNotification(String title, String body, String url, String category) {
        try {
            if (Build.VERSION.SDK_INT >= 33 &&
                checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return;
            // Category -> channel: cancel Soft, offers/mega/products
            // their own light channels, everything else (orders,
            // delivery, payments, returns, support, admin) light info.
            String channel = "firoza_info_v4";
            if (category != null && category.equals("cancellations")) channel = "firoza_cancel_v1";
            else if (category != null && category.matches("offers|mega|products|security"))
                channel = "firoza_" + category;
            Intent intent = new Intent(this, MainActivity.class);
            intent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            if (url != null && url.startsWith("/") && !url.startsWith("//")) intent.putExtra("url", url);
            PendingIntent pi = PendingIntent.getActivity(this, (int) System.currentTimeMillis(),
                intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
            Notification.Builder b = Build.VERSION.SDK_INT >= 26
                ? new Notification.Builder(this, channel) : new Notification.Builder(this);
            b.setSmallIcon(android.R.drawable.ic_dialog_info)
             .setContentTitle(title == null ? "Firoza Super Shop" : title)
             .setContentText(body == null ? "" : body)
             .setStyle(new Notification.BigTextStyle().bigText(body == null ? "" : body))
             .setAutoCancel(true)
             .setContentIntent(pi);
            if (Build.VERSION.SDK_INT < 26) b.setPriority(Notification.PRIORITY_HIGH);
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) nm.notify((int) (System.currentTimeMillis() % 100000), b.build());
        } catch (Throwable ignored) {}
    }
    public class NativeBridge {
        @JavascriptInterface public String getAppRole() { return APP_ROLE; }
        @JavascriptInterface public String getAppVersion() { return APP_VERSION; }
        @JavascriptInterface public void downloadUpdate(String url) { runOnUiThread(() -> { try {
          android.app.DownloadManager dm=(android.app.DownloadManager)getSystemService(DOWNLOAD_SERVICE);
          android.app.DownloadManager.Request r=new android.app.DownloadManager.Request(android.net.Uri.parse(url));
          r.setTitle("Firoza update"); r.setMimeType("application/vnd.android.package-archive");
          r.setNotificationVisibility(android.app.DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
          r.setDestinationInExternalPublicDir(android.os.Environment.DIRECTORY_DOWNLOADS,"firoza-update.apk");
          dm.enqueue(r); android.widget.Toast.makeText(MainActivity.this,"Update download hocche, sesh hole notification e tap kore Install korun",android.widget.Toast.LENGTH_LONG).show();
        } catch(Throwable e){ try{startActivity(new android.content.Intent(android.content.Intent.ACTION_VIEW,android.net.Uri.parse(url)));}catch(Throwable ignored){} } }); }
        @JavascriptInterface public String getDeviceName() { return Build.MANUFACTURER + " " + Build.MODEL; }
        // Filled by FirebaseMessagingService once owner google-services.json
        // is added (see FIREBASE-SETUP.md); empty until then — never faked.
        @JavascriptInterface public String getLastCrash() {
            try { return getSharedPreferences("firoza", MODE_PRIVATE).getString("last_crash", ""); }
            catch (Throwable ignored) { return ""; }
        }
        @JavascriptInterface public String getFcmToken() {
            return getSharedPreferences("firoza", MODE_PRIVATE).getString("fcm_token", "");
        }
        @JavascriptInterface public void showNotification(String title, String body, String url, String category) {
            runOnUiThread(() -> showNativeNotification(title, body, url, category));
        }
        @JavascriptInterface public void requestNotificationPermission() {
            runOnUiThread(() -> {
                if (Build.VERSION.SDK_INT >= 33 &&
                    checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED)
                    requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 2001);
            });
        }
        // Camera/mic only when user taps scan/voice — never at launch.
        @JavascriptInterface public void requestMicrophonePermission() {
            runOnUiThread(() -> {
                if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED)
                    requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, 2004);
            });
        }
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
                + ",\"microphone\":" + (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED)
                + ",\"location\":" + (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED)
                + ",\"photos\":\"ask-every-time\"}";
        }
        @JavascriptInterface public void openAppSettings() {
            runOnUiThread(() -> {
                try {
                    Intent i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                    i.setData(Uri.parse("package:" + getPackageName()));
                    startActivity(i);
                } catch (Throwable ignored) {}
            });
        }
        @JavascriptInterface public void openNotificationSettings() {
            runOnUiThread(() -> {
                try {
                    Intent i = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
                    i.putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName());
                    startActivity(i);
                } catch (Throwable ignored) {}
            });
        }
    }

    private void openInBrowser(Uri u) {
        try {
            Intent i = new Intent(Intent.ACTION_VIEW, u);
            i.setPackage("com.android.chrome");
            startActivity(i);
        } catch (Throwable e) {
            try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Throwable ignored) {}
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
        } catch (Throwable ignored) {}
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
            if (resultCode == RESULT_OK && cameraPhotoUri != null) {
                // Camera wrote to EXTRA_OUTPUT; data is usually null.
                result = new Uri[]{ cameraPhotoUri };
            } else if (resultCode == RESULT_OK && data != null) {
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
            cameraPhotoUri = null;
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
        try { requireNotificationAccess(); } catch (Throwable ignored) {}
        try { checkForWebUpdate(); } catch (Throwable ignored) {}
    }

    @Override protected void onPause() {
        CookieManager.getInstance().flush();
        super.onPause();
    }

    // King 2026-12-28 crash fix v2: FirebaseInitProvider removed from the
    // manifest (it ran before Activity and any Firebase init failure
    // crashed the app on open, uncatchable). Lazy init here, fully
    // guarded: push may fail, the shop app must always open.
    private com.google.android.gms.tasks.Task<String> initFirebaseAndToken() {
        try { com.google.firebase.FirebaseApp.initializeApp(this); } catch (Throwable ignored) {}
        try { return com.google.firebase.messaging.FirebaseMessaging.getInstance().getToken(); }
        catch (Throwable ignored) { return null; }
    }
}
