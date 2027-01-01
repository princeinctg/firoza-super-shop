package com.firoza.supershop.operator;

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
import android.os.Handler;
import android.os.Looper;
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
import android.webkit.ValueCallback;
import android.webkit.PermissionRequest;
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
    // Heartbeat so a stale app_foreground=true (process killed while open)
    // never suppresses background alerts forever (King 2026-12-28).
    private final Handler heartbeatHandler = new Handler(Looper.getMainLooper());
    private final Runnable foregroundHeartbeat = new Runnable() {
        @Override public void run() {
          try {
            getSharedPreferences("firoza", MODE_PRIVATE).edit()
                .putBoolean("app_foreground", true)
                .putLong("app_foreground_at", System.currentTimeMillis()).apply();
          } catch (Throwable ignored) {}
            heartbeatHandler.postDelayed(this, 20_000);
        }
    };
    private static final String OPERATOR_URL = "https://firoza-super-shop-1j8x.vercel.app";
    private static final String ALLOWED_HOST = "firoza-super-shop-1j8x.vercel.app";
    private static final String API_HOST = "firoza-api-backup.vercel.app";
    private static final String APP_SCHEME = "firoza-operator";
    private static final int FILE_CHOOSER = 1001;
    private RichWebView web;
    private ValueCallback<Uri[]> fileCallback;
    private PermissionRequest pendingCameraRequest;
    private Uri cameraPhotoUri;
    private ProgressBar bar;
    private LinearLayout firozaSplash;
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

        // FLAG_SECURE: screenshots, screen recording, casting and the
        // recent-apps preview all show black / no protected content.
        getWindow().setFlags(WindowManager.LayoutParams.FLAG_SECURE,
                WindowManager.LayoutParams.FLAG_SECURE);

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.WHITE);
        // King 2026-12-26: keyboard clipboard pic tap did nothing in
        // the app — stock WebView has no rich-content (commitContent)
        // support. RichWebView declares image/* and delivers the
        // committed photo to the page as firoza-paste-image.
        web = new RichWebView(this);
        web.setPasteImageListener(dataUrl -> web.evaluateJavascript(
            "(function(d){window.__firozaPendingPaste=window.__firozaPendingPaste||[];"
            + "window.__firozaPendingPaste.push(d);"
            + "window.dispatchEvent(new CustomEvent('firoza-paste-image',{detail:{dataUrl:d}}));})('"
            + dataUrl + "')", null));
        web.setBackgroundColor(Color.WHITE);
        root.addView(web, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        bar = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        bar.setMax(100);
        FrameLayout.LayoutParams bp = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, 8);
        root.addView(bar, bp);
        // King 2026-12-26: malik er purono phone e first open sada screen.
        // WebView first paint er age branded splash dekhabe, white na.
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
        splashSub.setText("Operator Panel — Loading…");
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
                    if (u.getQueryParameter("app") == null) b.appendQueryParameter("app", "operator");
                    if (u.getQueryParameter("panel") == null) b.appendQueryParameter("panel", "operator");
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
                if ("tel".equals(scheme) || "sms".equals(scheme) || "mailto".equals(scheme)
                        || "wa.me".equals(u.getHost())
                        || (u.getHost() != null && u.getHost().endsWith("whatsapp.com"))) {
                    // Leaving to call/WhatsApp is normal work, not a screenshot.
                    suppressFocusAlertUntil = System.currentTimeMillis() + 60_000;
                    focusLostAt = 0;
                    try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Throwable ignored) {}
                    return true;
                }

                // King 2026-12-24: Google blocks OAuth in WebView and the
                // API host was not allowlisted, so the Google button did
                // nothing. Open Google login in the system browser; the
                // server redirects back via operator deep link with session.
                if (API_HOST.equals(u.getHost()) && u.getPath() != null
                        && u.getPath().startsWith("/api/auth/google")
                        && !u.getPath().contains("callback")) {
                    Uri.Builder b = u.buildUpon();
                    if (u.getQueryParameter("app") == null) b.appendQueryParameter("app", "operator");
                    if (u.getQueryParameter("panel") == null) b.appendQueryParameter("panel", "operator");
                    openInBrowser(b.build());
                    return true;
                }
                if ("accounts.google.com".equals(u.getHost())) { openInBrowser(u); return true; }
                if (ALLOWED_HOST.equals(u.getHost())) return false;
                if ("https".equals(scheme) || "http".equals(scheme)) { openInBrowser(u); return true; }
                return true;
            }
            @Override public boolean onRenderProcessGone(WebView v, android.webkit.RenderProcessGoneDetail detail) {
                // Renderer died (OOM/old WebView): keep the app alive.
                try { if (firozaSplash != null) firozaSplash.setVisibility(android.view.View.VISIBLE); } catch (Throwable ignored) {}
                try { v.loadUrl(OPERATOR_URL); } catch (Throwable ignored) {}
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
            @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb,
                    FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = cb;
                cameraPhotoUri = null;
                try {
                    // King 2026-12-26: "Camera access off kno?" — staff apps
                    // used FileChooserParams.createIntent(), which ignores
                    // capture= and only builds a document picker, so the
                    // AI Camera / Take photo button never opened the camera.
                    // Same fix as customer app (2026-12-24): handle capture
                    // ourselves via the camera app + CameraFileProvider
                    // (no CAMERA permission needed for ACTION_IMAGE_CAPTURE).
                    // King 2026-12-28: "Upload sound dela pic Gallery
                    // show kore" — chooser ignored accept types and always
                    // opened image gallery. Audio inputs (notification
                    // sound upload) must open the audio/file picker.
                    String[] acceptTypes = params.getAcceptTypes();
                    boolean wantsAudio = false;
                    if (acceptTypes != null) for (String t : acceptTypes) {
                        if (t == null) continue;
                        String lt = t.trim().toLowerCase();
                        if (lt.startsWith("audio/") || lt.equals(".mp3") || lt.equals(".wav")
                            || lt.equals(".ogg") || lt.equals(".m4a") || lt.equals(".aac")
                            || lt.equals(".webm")) wantsAudio = true;
                    }
                    if (wantsAudio) {
                        Intent pick = new Intent(Intent.ACTION_GET_CONTENT);
                        pick.setType("audio/*");
                        pick.addCategory(Intent.CATEGORY_OPENABLE);
                        pick.putExtra(Intent.EXTRA_MIME_TYPES,
                            new String[]{ "audio/*" });
                        startActivityForResult(
                            Intent.createChooser(pick, "Choose sound"), FILE_CHOOSER);
                    } else if (params.isCaptureEnabled()) {
                        java.io.File dir = new java.io.File(getCacheDir(), "camera");
                        if (!dir.exists()) dir.mkdirs();
                        String name = "photo-" + System.currentTimeMillis() + ".jpg";
                        cameraPhotoUri = new Uri.Builder().scheme("content")
                            .authority("com.firoza.supershop.operator.fileprovider")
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
                    } else if (params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) {
                        Intent pick = new Intent(Intent.ACTION_GET_CONTENT);
                        pick.setType("image/*");
                        pick.addCategory(Intent.CATEGORY_OPENABLE);
                        pick.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                        startActivityForResult(
                            Intent.createChooser(pick, "Choose photo"), FILE_CHOOSER);
                    } else {
                        // King 2026-12-28: "Gallery khule, camera khule
                        // na" — some WebViews report capture disabled
                        // even for capture="environment", so the AI
                        // Camera tap opened only the gallery. Single
                        // image input now always offers Camera +
                        // Gallery; multi stays gallery-only.
                        Intent pick = new Intent(Intent.ACTION_GET_CONTENT);
                        pick.setType("image/*");
                        pick.addCategory(Intent.CATEGORY_OPENABLE);
                        Intent chooser = Intent.createChooser(pick, "Camera / Gallery");
                        try {
                            java.io.File dir = new java.io.File(getCacheDir(), "camera");
                            if (!dir.exists()) dir.mkdirs();
                            String name = "photo-" + System.currentTimeMillis() + ".jpg";
                            cameraPhotoUri = new Uri.Builder().scheme("content")
                                .authority("com.firoza.supershop.operator.fileprovider")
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
                            chooser.putExtra(Intent.EXTRA_INITIAL_INTENTS,
                                new Intent[]{ cam });
                        } catch (Throwable ignored) { cameraPhotoUri = null; }
                        startActivityForResult(chooser, FILE_CHOOSER);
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
            @Override public void onPermissionRequest(PermissionRequest req) {
                // King 2026-12-29: mic prompt never appeared — no
                // RECORD_AUDIO in manifest, audio denied outright.
                // Camera AND microphone now ask Android first.
                suppressFocusAlertUntil = System.currentTimeMillis() + 60_000;
                boolean wantsMedia = false;
                for (String r : req.getResources())
                    if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(r)
                            || PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(r)) wantsMedia = true;
                if (!wantsMedia) { req.deny(); return; }
                if (!requestMissingMediaPermissions(req)) grantGrantedMedia(req);
            }
        });
        String deep = deepLinkUrl(getIntent());
        if (deep != null) web.loadUrl(deep);
        else web.loadUrl(OPERATOR_URL); // never restore stale external/Google URL on launch
    }


    // ---- King notification permission/channels/deep-link -------------------
    private static final String APP_ROLE = "operator";
    // Keep in sync with build-apk.sh --version-name; web reads it via
    // the bridge instead of hardcoding a drifting label.
    private static final String APP_VERSION = "3.13";
    private void createNotificationChannels() {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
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
            orderCh.setSound(android.net.Uri.parse("android.resource://" + getPackageName() + "/raw/order_sound"),
                new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build());
            nm.createNotificationChannel(orderCh);
            NotificationChannel cancelCh = new NotificationChannel("firoza_cancel_v1",
                "\u274C Order Cancelled", NotificationManager.IMPORTANCE_HIGH);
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
    // Permission granted is not enough: owner phone may have the app or
    // Orders channel switched OFF in Settings, which silently drops every
    // alert. Treat that as not granted so the gate opens Settings.
    private boolean notificationsEnabled() {
        try {
            if (Build.VERSION.SDK_INT >= 33
                && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED)
                return false;
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return false;
            if (Build.VERSION.SDK_INT >= 24 && !nm.areNotificationsEnabled()) return false;
            if (Build.VERSION.SDK_INT >= 26) {
                NotificationChannel ch = nm.getNotificationChannel("firoza_order_v6");
                if (ch != null && ch.getImportance() == NotificationManager.IMPORTANCE_NONE) return false;
            }
            return true;
        } catch (Throwable e) { return false; }
    }
    private void requireNotificationAccess() {
        if (notificationsEnabled()) return;
        if (notifGateShowing) return;
        notifGateShowing = true;
        new AlertDialog.Builder(this)
            .setTitle("Allow notifications")
            .setMessage("Notification access must be allowed to use this app. Order and delivery alerts will come here.")
            .setCancelable(false)
            .setPositiveButton("Allow", (d, w) -> {
                notifGateShowing = false;
                if (Build.VERSION.SDK_INT >= 33
                    && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED)
                    requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 2001);
                else {
                    try {
                        Intent i = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
                        i.putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName());
                        startActivity(i);
                    } catch (Throwable ignored) {}
                }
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
    // Real Android notification from in-app polling while the app process
    // is alive (WebView has no Web Push; closed-app needs owner Firebase).
    public void showNativeNotification(String title, String body, String url, String category) {
        try {
            if (Build.VERSION.SDK_INT >= 33 &&
                checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return;
            String channel = channelFor(category, "");
            Intent intent = new Intent(this, MainActivity.class);
            intent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            if (url != null && url.startsWith("/") && !url.startsWith("//")) intent.putExtra("url", url);
            PendingIntent pi = PendingIntent.getActivity(this, (int) System.currentTimeMillis(),
                intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
            Notification.Builder b = Build.VERSION.SDK_INT >= 26
                ? new Notification.Builder(this, channel) : new Notification.Builder(this);
            b.setSmallIcon(android.R.drawable.ic_dialog_info)
             .setContentTitle(title == null ? "Firoza Super Shop" : (title.startsWith("🛒") || title.startsWith("⏰") || title.startsWith("📦") || title.startsWith("🚨") || title.startsWith("🔔") ? title : prefixFor(channel) + title))
             .setContentText(body == null ? "" : body)
             .setStyle(new Notification.BigTextStyle().bigText(body == null ? "" : body))
             .setAutoCancel(true)
             .setCategory(Notification.CATEGORY_ALARM)
             .setVisibility(Notification.VISIBILITY_PUBLIC)
             .setDefaults(Notification.DEFAULT_SOUND | Notification.DEFAULT_VIBRATE)
             .setContentIntent(pi);
            if (Build.VERSION.SDK_INT < 26) b.setPriority(Notification.PRIORITY_HIGH);
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            Notification alert = b.build();
            if (channel.contains("order") || channel.contains("security"))
                alert.flags |= Notification.FLAG_INSISTENT;
            if (nm != null) nm.notify((int) (System.currentTimeMillis() % 100000), alert);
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
        // King 2026-12-26 owner-notification fix: web panel syncs its
        // staff session here so AlertService can poll in the background
        // (closed app / killed WebView). Tokens stay in private app
        // storage (allowBackup=false); logout clears them + stops service.
        @JavascriptInterface public boolean syncStaffSession(String access, String refresh, String role, String userKey) {
            try {
                SharedPreferences p = getSharedPreferences("firoza", MODE_PRIVATE);
                String oldUser = p.getString("staff_user_key", "");
                SharedPreferences.Editor e = p.edit();
                if (access != null && !access.isEmpty()) e.putString("staff_access", access);
                if (refresh != null && !refresh.isEmpty()) e.putString("staff_refresh", refresh);
                if (role != null && !role.isEmpty()) e.putString("staff_role", role);
                if (userKey != null && !userKey.isEmpty()) {
                    e.putString("staff_user_key", userKey);
                    if (!oldUser.isEmpty() && !oldUser.equals(userKey)) {
                        e.remove("alert_seen_ids");
                        e.putBoolean("alert_baseline_done", false);
                    }
                }
                e.putLong("staff_session_updated", System.currentTimeMillis());
                e.apply();
                runOnUiThread(() -> AlertService.start(MainActivity.this));
                return AlertService.hasSession(MainActivity.this);
            } catch (Throwable e) { return false; }
        }
        @JavascriptInterface public String getStaffSession() {
            try {
                SharedPreferences p = getSharedPreferences("firoza", MODE_PRIVATE);
                org.json.JSONObject o = new org.json.JSONObject();
                o.put("token", p.getString("staff_access", ""));
                o.put("refreshToken", p.getString("staff_refresh", ""));
                o.put("role", p.getString("staff_role", ""));
                o.put("userKey", p.getString("staff_user_key", ""));
                o.put("updatedAt", p.getLong("staff_session_updated", 0));
                return o.toString();
            } catch (Throwable e) { return "{}"; }
        }
        @JavascriptInterface public void clearStaffSession() {
            try {
                getSharedPreferences("firoza", MODE_PRIVATE).edit()
                    .remove("staff_access").remove("staff_refresh")
                    .remove("staff_role").remove("staff_user_key")
                    .remove("alert_seen_ids").putBoolean("alert_baseline_done", false)
                    .apply();
                runOnUiThread(() -> AlertService.stop(MainActivity.this));
            } catch (Throwable ignored) {}
        }
        @JavascriptInterface public boolean startAlertService() {
            runOnUiThread(() -> AlertService.start(MainActivity.this));
            return AlertService.hasSession(MainActivity.this) && notificationsEnabled();
        }
        @JavascriptInterface public String getAlertServiceStatus() {
            try {
                SharedPreferences p = getSharedPreferences("firoza", MODE_PRIVATE);
                org.json.JSONObject o = new org.json.JSONObject();
                o.put("hasSession", AlertService.hasSession(MainActivity.this));
                o.put("notificationsEnabled", notificationsEnabled());
                o.put("lastOk", p.getLong("alert_last_ok", 0));
                o.put("version", APP_VERSION);
                o.put("batteryUnrestricted", AlertService.batteryUnrestricted(MainActivity.this));
                return o.toString();
            } catch (Throwable e) { return "{}"; }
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
        // King 2026-12-26: in-app "Paste pic" — navigator.clipboard
        // is blocked in WebView, so read the system clipboard natively
        // (app is foreground, allowed). Returns a data URL or "".
        @JavascriptInterface public String readClipboardImage() {
            try {
                android.content.ClipboardManager cm = (android.content.ClipboardManager)
                    getSystemService(Context.CLIPBOARD_SERVICE);
                if (cm == null || !cm.hasPrimaryClip()) return "";
                android.content.ClipData clip = cm.getPrimaryClip();
                if (clip == null) return "";
                for (int i = 0; i < clip.getItemCount(); i++) {
                    Uri u = clip.getItemAt(i).getUri();
                    if (u != null) {
                        String d = RichWebView.readUriAsDataUrl(MainActivity.this, u, null);
                        if (d != null) return d;
                    }
                }
            } catch (Throwable ignored) {}
            return "";
        }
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
        // Operator app: delivery location only, asked on user tap. No background tracking.
        @JavascriptInterface public void requestLocationPermission() {
            runOnUiThread(() -> {
                if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED)
                    requestPermissions(new String[]{Manifest.permission.ACCESS_FINE_LOCATION,
                        Manifest.permission.ACCESS_COARSE_LOCATION}, 2003);
            });
        }
        @JavascriptInterface public String getPermissionStatus() {
            return "{\"notifications\":" + notificationsEnabled()
                + ",\"camera\":" + (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED)
                + ",\"microphone\":" + (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED)
                + ",\"location\":" + (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED || checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED)
                + ",\"photos\":\"ask-every-time\"}";
        }
        @JavascriptInterface public void openBatterySettings() {
            runOnUiThread(() -> {
                try {
                    Intent i = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
                    i.setData(Uri.parse("package:" + getPackageName()));
                    startActivity(i);
                } catch (Throwable e) {
                    try { startActivity(new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)); }
                    catch (Throwable ignored) {}
                }
            });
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
    // firoza-operator://auth/google/callback#token=... or
    // firoza-operator://login?error=... -> load same path on panel site.
    private String appDeepLink(Intent intent) {
        if (intent == null || intent.getData() == null) return null;
        Uri d = intent.getData();
        if (!APP_SCHEME.equals(d.getScheme())) return null;
        String path = d.getPath() == null ? "" : d.getPath();
        String hostPart = d.getHost() == null ? "" : d.getHost();
        String full = "/" + hostPart + path;
        if (!full.startsWith("/auth/google/callback") && !full.startsWith("/login")) return null;
        StringBuilder url = new StringBuilder(OPERATOR_URL).append(full);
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
        if (url.startsWith("/") && !url.startsWith("//")) return OPERATOR_URL + url;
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
            Uri[] result;
            boolean cameraWrote = false;
            if (resultCode == RESULT_OK && cameraPhotoUri != null) {
                // Camera wrote to EXTRA_OUTPUT; data is usually null.
                // But a gallery pick from the Camera/Gallery chooser
                // also returns RESULT_OK with data while the camera
                // file stays empty — never return that empty file.
                try {
                    java.io.File cf = new java.io.File(getCacheDir(),
                        "camera/" + cameraPhotoUri.getLastPathSegment());
                    cameraWrote = cf.exists() && cf.length() > 0;
                } catch (Throwable ignored) {}
            }
            if (cameraWrote) {
                result = new Uri[]{ cameraPhotoUri };
            } else {
                result = WebChromeClient.FileChooserParams.parseResult(resultCode, data);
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
        try { heartbeatHandler.removeCallbacks(foregroundHeartbeat); } catch (Throwable ignored) {}
        try { foregroundHeartbeat.run(); } catch (Throwable ignored) {}
        try { AlertService.start(this); } catch (Throwable ignored) {}
        try { requireNotificationAccess(); } catch (Throwable ignored) {}
        try { checkForWebUpdate(); } catch (Throwable ignored) {}
    }

    @Override protected void onPause() {
        heartbeatHandler.removeCallbacks(foregroundHeartbeat);
        getSharedPreferences("firoza", MODE_PRIVATE).edit().putBoolean("app_foreground", false).apply();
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
