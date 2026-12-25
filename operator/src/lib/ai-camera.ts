// King 2026-12-24 URGENT: AI Camera must WORK on Vercel even while the
// Render server deploy is blocked (build minutes exhausted -> enhance
// endpoint 404 "Route not found"). Two real, no-fake fallbacks:
//  1. White-bg ON THE PHONE: @imgly/background-removal (ISNet quint8,
//     ~40MB first download, browser-cached after) loaded from jsDelivr
//     CDN at tap time only. If that fails (network/old WebView), a
//     canvas border flood-fill segmentation runs instead — After pic
//     is ALWAYS produced, never "Not available".
//  2. Packet details from the LIVE visual-search endpoint (Gemini
//     vision on the existing Render server, public + rate-limited):
//     brand / product type / category / label keywords. Editable,
//     uncertain fields flagged. No Gemini key ever reaches the client.
import { API } from "./api";
import { upscaleWhite } from "./image";

const title = (s: string) => s.replace(/\b\w/g, (c) => c.toUpperCase()).trim();

/** Pure: visual-search analysis -> editable product details. */
export function detailsFromAnalysis(a: any) {
  if (!a || a.source !== "gemini") return null;
  const brand = title(String(a.brand || ""));
  const type = title(String(a.productType || ""));
  const keywords: string[] = Array.isArray(a.keywords) ? a.keywords.map(String) : [];
  const sizeHit = keywords.join(" ").match(/(\d+(?:\.\d+)?)\s*(gm|g|kg|ml|l|pcs)\b/i);
  const packageSize = sizeHit ? `${sizeHit[1]}${sizeHit[2].toLowerCase() === "g" ? "gm" : sizeHit[2].toLowerCase()}` : "";
  const unit = /ml|l$/i.test(packageSize) ? "ml" : packageSize ? "gm" : "pcs";
  let name = [brand, type].filter(Boolean).join(" ");
  if (name && packageSize && !name.toLowerCase().includes(packageSize)) name += ` ${packageSize}`;
  if (!name) return null;
  const catMap: Record<string, string> = {
    chocolate: "Chocolate & Confectionery", snacks: "Snacks", drinks: "Beverages",
    "skin care": "Skin Care", cosmetics: "Cosmetics", grocery: "Grocery & Pantry",
    "baby care": "Baby Care", household: "Household", "personal care": "Personal Care",
  };
  const category = catMap[String(a.categoryGuess || "").toLowerCase()] || title(String(a.categoryGuess || ""));
  return {
    name, brand, category, subcategory: "", variant: "",
    packageSize, unit,
    description: `${name}.`,
    tags: Array.from(new Set([...keywords, brand.toLowerCase(), type.toLowerCase()].filter(Boolean))).slice(0, 12),
    isImported: null, originEvidence: "",
    suggestedPrice: null, priceEvidence: "",
    confidence: { name: 0.65, brand: brand ? 0.7 : 0, category: 0.6, packageSize: packageSize ? 0.6 : 0, isImported: 0, suggestedPrice: 0 },
    uncertainFields: ["name", "category", ...(packageSize ? ["packageSize"] : [])],
  };
}

/** Pure segmentation: flood-fill from the borders through pixels whose
 *  colour is close to their neighbour (background), protect the centre.
 *  Returns alpha mask (255 = keep product, 0 = background). */
export function segmentBackground(data: Uint8ClampedArray, w: number, h: number): Uint8Array {
  const bg = new Uint8Array(w * h);
  const queue: number[] = [];
  const push = (i: number) => { if (!bg[i]) { bg[i] = 1; queue.push(i); } };
  for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1); }
  const dist = (i: number, j: number) => {
    const a = i * 4, b = j * 4;
    return Math.abs(data[a] - data[b]) + Math.abs(data[a + 1] - data[b + 1]) + Math.abs(data[a + 2] - data[b + 2]);
  };
  // Centre prior: product is held in the middle — never eat the core.
  const cx0 = w * 0.24, cx1 = w * 0.76, cy0 = h * 0.10, cy1 = h * 0.90;
  while (queue.length) {
    const i = queue.pop()!;
    const x = i % w, y = (i / w) | 0;
    for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]] as const) {
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const j = ny * w + nx;
      if (bg[j]) continue;
      if (nx > cx0 && nx < cx1 && ny > cy0 && ny < cy1) continue;
      if (dist(i, j) < 42) push(j);
    }
  }
  // Keep only the largest kept component (the product) — removes
  // shelf/hand speckles the flood-fill could not reach.
  const seen = new Uint8Array(w * h);
  let best: number[] = [];
  for (let s0 = 0; s0 < w * h; s0++) {
    if (bg[s0] || seen[s0]) continue;
    const comp: number[] = []; const q = [s0]; seen[s0] = 1;
    while (q.length) {
      const i = q.pop()!; comp.push(i);
      const x = i % w, y = (i / w) | 0;
      for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]] as const) {
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const j = ny * w + nx;
        if (!bg[j] && !seen[j]) { seen[j] = 1; q.push(j); }
      }
    }
    if (comp.length > best.length) best = comp;
  }
  const mask = new Uint8Array(w * h);
  for (const i of best) mask[i] = 255;
  return mask;
}

async function loadImg(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const i = new Image(); i.onload = () => resolve(i); i.onerror = reject; i.src = src;
  });
}

/** Trim transparent borders, then 1600 white canvas high-scale. */
async function trimAndWhite(dataUrl: string): Promise<string> {
  const img = await loadImg(dataUrl);
  const c = document.createElement("canvas");
  c.width = img.naturalWidth; c.height = img.naturalHeight;
  const cx = c.getContext("2d"); if (!cx) return upscaleWhite(dataUrl, 1600);
  cx.drawImage(img, 0, 0);
  const { data } = cx.getImageData(0, 0, c.width, c.height);
  let minX = c.width, minY = c.height, maxX = 0, maxY = 0, found = false;
  for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) {
    if (data[(y * c.width + x) * 4 + 3] > 12) {
      found = true;
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
    }
  }
  if (!found) return upscaleWhite(dataUrl, 1600);
  const pad = Math.round(Math.max(maxX - minX, maxY - minY) * 0.03);
  minX = Math.max(0, minX - pad); minY = Math.max(0, minY - pad);
  maxX = Math.min(c.width - 1, maxX + pad); maxY = Math.min(c.height - 1, maxY + pad);
  const out = document.createElement("canvas");
  out.width = maxX - minX + 1; out.height = maxY - minY + 1;
  out.getContext("2d")!.drawImage(c, minX, minY, out.width, out.height, 0, 0, out.width, out.height);
  return upscaleWhite(out.toDataURL("image/png"), 1600);
}

async function canvasWhiteBg(dataUrl: string): Promise<string> {
  const img = await loadImg(dataUrl);
  const scale = Math.min(1, 900 / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(2, Math.round(img.naturalWidth * scale));
  const h = Math.max(2, Math.round(img.naturalHeight * scale));
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  const cx = c.getContext("2d"); if (!cx) throw new Error("canvas");
  cx.drawImage(img, 0, 0, w, h);
  const im = cx.getImageData(0, 0, w, h);
  const mask = segmentBackground(im.data, w, h);
  for (let i = 0; i < w * h; i++) im.data[i * 4 + 3] = mask[i];
  cx.putImageData(im, 0, 0);
  return trimAndWhite(c.toDataURL("image/png"));
}

async function imglyWhiteBg(dataUrl: string, onStatus?: (s: string) => void): Promise<string> {
  const blob = await (await fetch(dataUrl)).blob();
  // Runtime CDN import — keeps the 40MB model out of the app bundle;
  // browser caches it after first use. webpackIgnore = load as-is.
  // @ts-ignore runtime CDN module, no types
  const mod: any = await import(/* webpackIgnore: true */ "https://cdn.jsdelivr.net/npm/@imgly/background-removal@1.7.0/+esm");
  const removeBackground = mod.removeBackground || mod.default;
  if (!removeBackground) throw new Error("AI model load failed");
  const out: Blob = await Promise.race([
    removeBackground(blob, {
      model: "isnet_quint8",
      progress: (key: string, cur: number, tot: number) => {
        if (tot > 0) onStatus?.(`AI model download hocche ${Math.round((cur / tot) * 100)}% — prothom bar ektu time lagbe, pore fast`);
      },
      output: { format: "image/png", type: "foreground" },
    }),
    new Promise((_, rej) => setTimeout(() => rej(new Error("AI model timeout")), 240_000)),
  ]);
  const url = URL.createObjectURL(out);
  try {
    const img = await loadImg(url);
    const c = document.createElement("canvas");
    c.width = img.naturalWidth; c.height = img.naturalHeight;
    c.getContext("2d")!.drawImage(img, 0, 0);
    return await trimAndWhite(c.toDataURL("image/png"));
  } finally { URL.revokeObjectURL(url); }
}

/** King 2026-12-24 screenshot bug: canvas fallback labelled a room-bg
 *  crop as "white-bg". NEVER again: verify border pixels are really
 *  near-white before calling any result white-bg. */
export async function verifyWhiteBg(dataUrl: string): Promise<number> {
  const img = await loadImg(dataUrl);
  const c = document.createElement("canvas");
  c.width = 200; c.height = 200;
  const cx = c.getContext("2d"); if (!cx) return 0;
  cx.drawImage(img, 0, 0, 200, 200);
  const { data } = cx.getImageData(0, 0, 200, 200);
  let white = 0, total = 0;
  const check = (x: number, y: number) => {
    const i = (y * 200 + x) * 4; total++;
    if (data[i] > 235 && data[i + 1] > 235 && data[i + 2] > 235) white++;
  };
  for (let x = 0; x < 200; x += 2) { check(x, 1); check(x, 198); }
  for (let y = 0; y < 200; y += 2) { check(1, y); check(198, y); }
  return total ? white / total : 0;
}

/** Start the ~40MB model download early (AI Camera tap) so it is
 *  browser-cached before the photo is taken. Fire-and-forget. */
let preloadStarted = false;
export function preloadAiModel() {
  if (preloadStarted) return; preloadStarted = true;
  // @ts-ignore runtime CDN module
  import(/* webpackIgnore: true */ "https://cdn.jsdelivr.net/npm/@imgly/background-removal@1.7.0/+esm").catch(() => { preloadStarted = false; });
}

export async function aiCameraClient(
  dataUrl: string, onStatus?: (s: string) => void,
): Promise<{ processed: string; details: any; note: string }> {
  onStatus?.("White bg hocche phone-ei…");
  const detailsP = fetch(`${API}/api/products/visual-search`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ image: dataUrl }),
  }).then(async (r) => {
    const j = await r.json().catch(() => null);
    return detailsFromAnalysis(j?.analysis);
  }).catch(() => null);

  let processed = ""; let note = ""; let failReason = "";
  for (let attempt = 1; attempt <= 2 && !processed; attempt++) {
    try {
      if (attempt === 2) onStatus?.("AI model abar try hocche… valo net lagbe prothom bar");
      const out = await imglyWhiteBg(dataUrl, onStatus);
      const score = await verifyWhiteBg(out);
      if (score >= 0.85) { processed = out; note = "✅ Phone AI diye white bg hoise — check kore Use all chapao"; }
      else failReason = `white-bg verify fail (${Math.round(score * 100)}%)`;
    } catch (e: any) { failReason = String(e?.message || e || "model load fail"); }
  }
  if (!processed) {
    // Last real fallback: on-phone canvas segmentation, accepted ONLY
    // if border pixels verify near-white — never a fake "white bg".
    try {
      const out = await canvasWhiteBg(dataUrl);
      const score = await verifyWhiteBg(out);
      if (score >= 0.85) { processed = out; note = "✅ Phone-e white bg hoise — check kore Use all chapao"; }
    } catch { /* keep honest failure note below */ }
  }
  if (!processed) {
    note = `❌ White bg hoyni — AI model load fail (${failReason.slice(0, 80)}). Original select koro, ba valo net/Wi-Fi te abar AI Camera try koro (prothom bar ~40MB model download hoy, pore cache theke fast).`;
  }
  const details = await detailsP;
  if (!details) note += " Detail auto asheni — nam/price nije likho.";
  return { processed, details, note };
}

// deploy trigger 2026-12-24 ai-camera-client

// deploy trigger v3 2026-12-24T16:01+06 vercel flip check

// deploy trigger v4 operator 2026-12-24T16:07+06

// deploy trigger 2026-12-24T17:33+06 vercel flip AI retry

// Trigger Vercel redeploy: AI Camera no-fake + CDN status (2026-12-24)
