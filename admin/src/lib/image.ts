// King: pics were making the web slow. Cloudinary CDN serves a small
// WebP/AVIF (f_auto) at the exact display width; other remote pics go
// through Next's image optimizer (resize + WebP + long cache). Data/blob/
// SVG/local pics pass through untouched.
const WIDTHS = [64, 96, 128, 160, 192, 256, 320, 384, 480, 640, 750, 828, 1080, 1200];
export function optimizedImage(src: any, width = 480): string {
  const s = typeof src === "string" ? src : "";
  if (!s || s.startsWith("data:") || s.startsWith("blob:") || /\.svg($|\?)/i.test(s)) return s;
  const w = WIDTHS.find((x) => x >= width) || 1200;
  if (s.includes("res.cloudinary.com") && s.includes("/image/upload/")) {
    if (s.includes("/image/upload/f_auto")) return s;
    return s.replace("/image/upload/", `/image/upload/f_auto,q_auto:eco,w_${w},c_limit/`);
  }
  if (/^https:\/\//i.test(s) || /^\/(?!\/)/.test(s))
    return `/_next/image?url=${encodeURIComponent(s)}&w=${w}&q=72`;
  return s;
}
/** Compress an upload before it leaves the phone: max dimension, WebP
 *  (JPEG fallback), quality stepped down until it is small. */
export async function compressUpload(file: File, maxDim = 900, maxChars = 420_000): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image(); i.onload = () => resolve(i); i.onerror = reject; i.src = url;
    });
    const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const cx = canvas.getContext("2d");
    if (!cx) throw new Error("canvas");
    cx.fillStyle = "#ffffff"; cx.fillRect(0, 0, canvas.width, canvas.height);
    cx.drawImage(img, 0, 0, canvas.width, canvas.height);
    for (const q of [0.78, 0.68, 0.58, 0.48]) {
      const webp = canvas.toDataURL("image/webp", q);
      const out = webp.startsWith("data:image/webp") ? webp : canvas.toDataURL("image/jpeg", q);
      if (out.length <= maxChars || q === 0.48) return out;
    }
    return canvas.toDataURL("image/jpeg", 0.6);
  } finally { URL.revokeObjectURL(url); }
}
