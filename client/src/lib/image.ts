// King: pics live in MongoDB, served by our API; Next image optimizer
// resizes to WebP/AVIF at the exact display width with long cache. Data/blob/
// SVG/local pics pass through untouched.
const WIDTHS = [64, 96, 128, 160, 192, 256, 320, 384, 480, 640, 750, 828, 1080, 1200];
export function optimizedImage(src: any, width = 480): string {
  const s = typeof src === "string" ? src : ""; // API rewrites legacy image hosts to Vercel
  if (!s || s.startsWith("data:") || s.startsWith("blob:") || /\.svg($|\?)/i.test(s)) return s;
  // King CDN 2026-12-24 (v2 trigger): MongoDB pics served direct from the API
  // origin measured ~1.0-1.3s each (cf-cache DYNAMIC). Route them
  // through the owner Vercel project's image optimizer instead: first
  // hit MISS, then Vercel edge HIT (measured 0.74s from a far VM,
  // 17.9KB vs 22.4KB direct) with 1y cache. NOT a second /_next/image
  // (that measured 8.3s). Widths bucketed to 480/750/1080 to limit
  // optimizer transformations. onImageError falls back to the original
  // MongoDB URL if the CDN ever fails, so pics never break.
  if (s.includes("/api/images/")) {
    const bw = width <= 480 ? 480 : width <= 750 ? 750 : width <= 1080 ? 1080 : 1600; // 2400 master theke CDN WebP convert, zoom e 1600
    return `https://firoza-super-shop-wv57.vercel.app/_next/image?url=${encodeURIComponent(s)}&w=${bw}&q=72`;
  }
  const w = WIDTHS.find((x) => x >= width) || 1200;
  if (/^https:\/\//i.test(s) || /^\/(?!\/)/.test(s))
    return `/_next/image?url=${encodeURIComponent(s)}&w=${w}&q=72`;
  return s;
}
/** Compress an upload before it leaves the phone: max dimension, WebP
 *  (JPEG fallback), quality stepped down until it is small. */
export async function compressUpload(file: File, maxDim = 900, maxChars = 420_000): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    // King 2026-12-23: some phone pics silently failed to decode here, so the
    // upload never reached the server and no image showed. Try
    // createImageBitmap first (wider format/EXIF support), then <img>, then
    // fall back to the original file bytes for server-accepted types.
    let src: CanvasImageSource; let sw = 0; let sh = 0;
    try {
      const bmp = await createImageBitmap(file);
      src = bmp; sw = bmp.width; sh = bmp.height;
    } catch {
      try {
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
          const i = new Image(); i.onload = () => resolve(i); i.onerror = reject; i.src = url;
        });
        src = img; sw = img.naturalWidth; sh = img.naturalHeight;
      } catch {
        if (/^image\/(png|jpe?g|webp|gif)$/i.test(file.type) && file.size <= 3_500_000) {
          return await new Promise<string>((resolve, reject) => {
            const r = new FileReader();
            r.onload = () => resolve(String(r.result)); r.onerror = reject;
            r.readAsDataURL(file);
          });
        }
        throw new Error(`this photo format (${file.type || "unknown"}) could not be read — try a JPG/PNG photo`);
      }
    }
    const scale = Math.min(1, maxDim / Math.max(sw, sh));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(sw * scale));
    canvas.height = Math.max(1, Math.round(sh * scale));
    const cx = canvas.getContext("2d");
    if (!cx) throw new Error("canvas");
    cx.fillStyle = "#ffffff"; cx.fillRect(0, 0, canvas.width, canvas.height);
    cx.drawImage(src, 0, 0, canvas.width, canvas.height);
    for (const q of [0.78, 0.68, 0.58, 0.48]) {
      const webp = canvas.toDataURL("image/webp", q);
      const out = webp.startsWith("data:image/webp") ? webp : canvas.toDataURL("image/jpeg", q);
      if (out.length <= maxChars || q === 0.48) return out;
    }
    return canvas.toDataURL("image/jpeg", 0.6);
  } finally { URL.revokeObjectURL(url); }
}

/** King 2026-12-23: a just-uploaded pic showed as a broken icon on the
 *  product page (first-hit transform not ready / cached error). On error,
 *  retry once with the original untransformed URL; if that also fails,
 *  hide the img so the gradient placeholder shows instead of a broken icon. */
export function onImageError(original: any) {
  return (e: any) => {
    const el = e.currentTarget as HTMLImageElement;
    const orig = typeof original === "string" ? original : "";
    if (orig && el.src !== orig && !el.dataset.fallback) {
      el.dataset.fallback = "1";
      el.src = orig;
    } else if (orig && el.dataset.fallback === "1") {
      // Audit 2027-01-02: one transient CDN/API failure left cards on the
      // placeholder. Retry the original once cache-busted before hiding.
      el.dataset.fallback = "2";
      el.src = orig + (orig.includes("?") ? "&" : "?") + "retry=1";
    } else {
      el.style.opacity = "0";
    }
  };
}

// deploy trigger 2026-12-24T17:33+06 vercel flip CDN+AI retry
