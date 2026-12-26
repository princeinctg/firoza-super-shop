package com.firoza.supershop.operator;

import android.net.Uri;
import android.os.Bundle;
import android.view.inputmethod.InputConnection;
import android.view.inputmethod.InputConnectionWrapper;
import android.view.inputmethod.InputContentInfo;

// API 25+ only — instantiated solely behind a Build.VERSION check in
// RichWebView, so this class is never loaded on API 24.
public class RichInputConnection extends InputConnectionWrapper {
    private final RichWebView web;
    public RichInputConnection(InputConnection target, boolean mutable, RichWebView web) {
        super(target, mutable);
        this.web = web;
    }
    @Override public boolean commitContent(InputContentInfo info, int flags, Bundle opts) {
        try {
            String mime = null;
            if (info.getDescription() != null && info.getDescription().getMimeTypeCount() > 0)
                mime = info.getDescription().getMimeType(0);
            if (mime != null && !mime.startsWith("image/")) return false;
            Uri uri = info.getContentUri();
            if (uri == null) return false;
            boolean granted = false;
            if ((flags & InputConnection.INPUT_CONTENT_GRANT_READ_URI_PERMISSION) != 0) {
                try { info.requestPermission(); granted = true; } catch (Exception ignored) {}
            }
            web.handleCommittedImage(uri, mime);
            // Permission must stay valid until the background read
            // finishes; release after a generous delay.
            if (granted) web.postDelayed(() -> {
                try { info.releasePermission(); } catch (Exception ignored) {}
            }, 60_000);
            return true;
        } catch (Exception e) {
            return false;
        }
    }
}
