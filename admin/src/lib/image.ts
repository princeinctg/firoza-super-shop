// King: pics live in MongoDB, served by our API; Next image optimizer
// resizes to WebP/AVIF at the exact display width with long cache. Data/blob/
// SVG/local pics pass through untouched.
const WIDTHS = [64, 96, 128, 160, 192, 256, 320, 384, 480, 640, 750, 828, 1080, 1200];
export function optimizedImage(src: any, width = 480): string {
  const s = typeof src === "string" ? src : ""; // API rewrites legacy image hosts to Vercel
  if (!s || s.startsWith("data:") || s.startsWith("blob:") || /\.svg($|\?)/i.test(s)) return s;
  // King CDN 2026-12-24: MongoDB pics served direct from the API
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
  let bmp: ImageBitmap | null = null;
  // King 2026-12-26: "Amr mobile theke product add hoie, Malik er
  // product add hoie na" — owner phone is older/low-RAM/slow-network.
  // Full-size camera decode (50MP bitmap) can hang/OOM that WebView,
  // and a 900k-char upload on mobile data died on the 25s API timeout
  // while King's newer phone/fast net worked. Decode resized where
  // supported, time-box every decode, and ALWAYS shrink until the
  // payload is small enough for a slow connection.
  const withTimeout = <T,>(p: Promise<T>, ms: number): Promise<T> =>
    Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(new Error("decode timeout")), ms))]);
  try {
    let src: CanvasImageSource; let sw = 0; let sh = 0;
    try {
      try {
        bmp = await withTimeout(createImageBitmap(file,
          { resizeWidth: maxDim, resizeQuality: "medium" } as ImageBitmapOptions), 12_000);
      } catch {
        bmp = await withTimeout(createImageBitmap(file), 12_000);
      }
      src = bmp; sw = bmp.width; sh = bmp.height;
    } catch {
      try {
        const img = await withTimeout(new Promise<HTMLImageElement>((resolve, reject) => {
          const i = new Image(); i.onload = () => resolve(i); i.onerror = reject; i.src = url;
        }), 12_000);
        src = img; sw = img.naturalWidth; sh = img.naturalHeight;
      } catch {
        // Original bytes only when genuinely small — a 3.5MB original
        // is a ~4.7M-char upload that slow mobile data cannot finish.
        if (/^image\/(png|jpe?g|webp|gif)$/i.test(file.type) && file.size <= 900_000) {
          return await new Promise<string>((resolve, reject) => {
            const r = new FileReader();
            r.onload = () => resolve(String(r.result)); r.onerror = reject;
            r.readAsDataURL(file);
          });
        }
        throw new Error(`Pic pora jay nai (${file.type || "unknown"}) — JPG/PNG pic dao, ba camera diye notun pic tulo / Photo could not be read — use a JPG/PNG photo`);
      }
    }
    if (!sw || !sh) throw new Error("Pic pora jay nai — onno pic dao / Photo could not be read — try another photo");
    let dim = maxDim;
    for (let round = 0; round < 5; round++) {
      const scale = Math.min(1, dim / Math.max(sw, sh));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(sw * scale));
      canvas.height = Math.max(1, Math.round(sh * scale));
      const cx = canvas.getContext("2d");
      if (!cx) throw new Error("canvas");
      cx.fillStyle = "#ffffff"; cx.fillRect(0, 0, canvas.width, canvas.height);
      cx.drawImage(src, 0, 0, canvas.width, canvas.height);
      let best = "";
      for (const q of [0.78, 0.68, 0.58, 0.48, 0.4]) {
        const webp = canvas.toDataURL("image/webp", q);
        const out = webp.startsWith("data:image/webp") ? webp : canvas.toDataURL("image/jpeg", q);
        if (out && out.length > 100) best = out;
        if (out.length > 100 && out.length <= maxChars) return out;
      }
      if (round === 4 && best) return best;
      dim = Math.max(480, Math.round(dim * 0.75));
    }
    throw new Error("Pic chhoto kora jay nai — onno pic dao / Photo could not be compressed — try another photo");
  } finally {
    try { bmp?.close?.(); } catch {}
    URL.revokeObjectURL(url);
  }
}

/** King 2026-12-24: high-scale finish for the AI white-bg product pic —
 *  1600x1600 pure-white canvas, product fills ~92%, slight sharpen/contrast,
 *  WebP compressed for MongoDB. */
export async function upscaleWhite(dataUrl: string, size = 1600): Promise<string> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const i = new Image(); i.onload = () => resolve(i); i.onerror = reject; i.src = dataUrl;
  });
  const canvas = document.createElement("canvas");
  canvas.width = size; canvas.height = size;
  const cx = canvas.getContext("2d");
  if (!cx) return dataUrl;
  cx.fillStyle = "#ffffff"; cx.fillRect(0, 0, size, size);
  cx.imageSmoothingEnabled = true; cx.imageSmoothingQuality = "high";
  try { (cx as any).filter = "contrast(1.04) saturate(1.04) brightness(1.01)"; } catch {}
  const scale = Math.min((size * 0.92) / img.naturalWidth, (size * 0.92) / img.naturalHeight);
  const w = Math.round(img.naturalWidth * scale), h = Math.round(img.naturalHeight * scale);
  cx.drawImage(img, Math.round((size - w) / 2), Math.round((size - h) / 2), w, h);
  for (const q of [0.92, 0.85, 0.76, 0.66]) {
    const webp = canvas.toDataURL("image/webp", q);
    const out = webp.startsWith("data:image/webp") ? webp : canvas.toDataURL("image/jpeg", q);
    if (out.length <= 950_000 || q === 0.66) return out;
  }
  return canvas.toDataURL("image/jpeg", 0.8);
}

/** CDN transform fail hole original pic, tao fail hole lukiye felo. */
export function onImageError(original: any) {
  return (e: any) => {
    const el = e.currentTarget as HTMLImageElement;
    const orig = typeof original === "string" ? original : "";
    if (orig && el.src !== orig && !el.dataset.fallback) {
      el.dataset.fallback = "1";
      el.src = orig;
    } else {
      el.style.opacity = "0";
    }
  };
}
