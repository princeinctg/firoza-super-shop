package com.firoza.supershop.operator;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.net.Uri;
import android.os.Build;
import android.util.Base64;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputConnection;
import android.webkit.WebView;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;

// King 2026-12-26: "Keyboard theke pic click korlam jai nai" — Gboard
// clipboard image tap uses the Android rich-content API
// (InputConnection.commitContent). A stock WebView never declares
// EditorInfo.contentMimeTypes, so the keyboard silently does nothing
// with a clipboard photo inside the app (Chrome declares it, WebView
// does not). This WebView declares image/* and intercepts
// commitContent, reads the photo natively, and hands it to the page
// as a data URL via the firoza-paste-image event (see MainActivity).
public class RichWebView extends WebView {
    public interface PasteImageListener { void onPasteImage(String dataUrl); }
    private PasteImageListener pasteListener;
    public RichWebView(Context ctx) { super(ctx); }
    public void setPasteImageListener(PasteImageListener l) { pasteListener = l; }

    @Override public InputConnection onCreateInputConnection(EditorInfo outAttrs) {
        InputConnection ic = super.onCreateInputConnection(outAttrs);
        if (ic == null) return null;
        if (Build.VERSION.SDK_INT >= 25) {
            outAttrs.contentMimeTypes = new String[]{"image/*"};
            return new RichInputConnection(ic, true, this);
        }
        return ic;
    }

    // Called by RichInputConnection (API 25+) on the UI thread.
    void handleCommittedImage(final Uri uri, final String mime) {
        new Thread(() -> {
            final String dataUrl = readUriAsDataUrl(getContext(), uri, mime);
            if (dataUrl != null && pasteListener != null)
                post(() -> pasteListener.onPasteImage(dataUrl));
        }).start();
    }

    // Read an image content URI into a data URL. Large photos are
    // downscaled/recompressed natively (max 1600px JPEG) so the
    // evaluateJavascript payload stays small; small originals pass
    // through untouched. Returns null on any failure — never fake.
    public static String readUriAsDataUrl(Context ctx, Uri uri, String mimeHint) {
        try {
            String mime = mimeHint;
            if (mime == null || !mime.startsWith("image/")) {
                try { mime = ctx.getContentResolver().getType(uri); } catch (Exception ignored) {}
            }
            if (mime == null || !mime.startsWith("image/")) mime = "image/jpeg";
            byte[] bytes;
            try (InputStream in = ctx.getContentResolver().openInputStream(uri)) {
                if (in == null) return null;
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                byte[] buf = new byte[65536]; int n;
                while ((n = in.read(buf)) > 0) {
                    out.write(buf, 0, n);
                    if (out.size() > 16 * 1024 * 1024) return null;
                }
                bytes = out.toByteArray();
            }
            if (bytes.length == 0) return null;
            if (bytes.length > 1_200_000) {
                Bitmap bmp = BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
                if (bmp != null) {
                    int max = Math.max(bmp.getWidth(), bmp.getHeight());
                    if (max > 1600) {
                        float s = 1600f / max;
                        bmp = Bitmap.createScaledBitmap(bmp,
                            Math.max(1, Math.round(bmp.getWidth() * s)),
                            Math.max(1, Math.round(bmp.getHeight() * s)), true);
                    }
                    ByteArrayOutputStream jpg = new ByteArrayOutputStream();
                    if (bmp.compress(Bitmap.CompressFormat.JPEG, 88, jpg)
                            && jpg.size() > 0 && jpg.size() < bytes.length) {
                        bytes = jpg.toByteArray(); mime = "image/jpeg";
                    }
                }
            }
            return "data:" + mime + ";base64," + Base64.encodeToString(bytes, Base64.NO_WRAP);
        } catch (Exception e) {
            return null;
        }
    }
}
