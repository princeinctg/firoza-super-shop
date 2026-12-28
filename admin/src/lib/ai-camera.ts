// King 2026-12-25 AI Camera fix: Nano Banana (Gemini image) SERVER
// first and ONLY. The old phone canvas/imgly fallback labelled a
// room-bg crop "white bg" because verify checked the white padding
// upscaleWhite added around it. Never again:
//  1. Server enhance (Vercel API) is the only white-bg path.
//  2. The RAW server image is verified BEFORE any white padding:
//     all 4 corners + edge midpoints must be near-pure-white.
//  3. Verify fail -> one strict retry; still fail -> honest ❌,
//     processed stays empty, Original is selected. No fake label.
//  4. Pass -> white borders trimmed, product full-scale on a
//     1600x1600 pure-white canvas (HD commercial finish).
import { API, wakeAiServer } from "./api";

// King 2026-12-25 night white-bg OFF korechilen; 2026-12-28 abar
// explicit ON: "Ha, white bg abar on koro" (Nano Banana moto, high
// scale). Safeguard: detail parallel (wait na), raw pic corner-verify
// fail hole reject + original select, original sobsomoy selectable.
export const AI_WHITE_BG_AUTO = true;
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

const isNearWhite = (data: Uint8ClampedArray, i: number) =>
  data[i] >= 242 && data[i + 1] >= 242 && data[i + 2] >= 242 &&
  Math.max(data[i], data[i + 1], data[i + 2]) - Math.min(data[i], data[i + 1], data[i + 2]) <= 10;

/** Pure: fraction of near-pure-white pixels in each corner square
 *  (8% of the smaller side) + the 4 edge midpoints. A room-bg photo
 *  scores low here even after white padding is added around it,
 *  because this runs on the RAW image. */
export function whiteCornerScore(data: Uint8ClampedArray, w: number, h: number) {
  const s = Math.max(2, Math.round(Math.min(w, h) * 0.08));
  const region = (x0: number, y0: number) => {
    let white = 0, total = 0;
    for (let y = y0; y < Math.min(h, y0 + s); y++)
      for (let x = x0; x < Math.min(w, x0 + s); x++) {
        total++; if (isNearWhite(data, (y * w + x) * 4)) white++;
      }
    return total ? white / total : 0;
  };
  const corners = [
    region(0, 0), region(w - s, 0), region(0, h - s), region(w - s, h - s),
    // Side midpoints only: a full-scale product legitimately
    // reaches the top/bottom centre, never the side centres.
    region(0, Math.round(h / 2 - s / 2)), region(w - s, Math.round(h / 2 - s / 2)),
  ];
  const score = corners.reduce((a, b) => a + b, 0) / corners.length;
  return { score, min: Math.min(...corners), corners };
}

/** Pass only when every corner/edge is really white — a product
 *  touching one corner may lower that corner, hence min >= 0.80
 *  with a high overall average. */
export const whiteBgPasses = (v: { score: number; min: number }) =>
  v.score >= 0.95 && v.min >= 0.8;

async function loadImg(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const i = new Image(); i.onload = () => resolve(i); i.onerror = reject; i.src = src;
  });
}

async function pixelsOf(dataUrl: string, cap = 480) {
  const img = await loadImg(dataUrl);
  const scale = Math.min(1, cap / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(2, Math.round(img.naturalWidth * scale));
  const h = Math.max(2, Math.round(img.naturalHeight * scale));
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  const cx = c.getContext("2d"); if (!cx) throw new Error("canvas");
  cx.fillStyle = "#ffffff"; cx.fillRect(0, 0, w, h);
  cx.drawImage(img, 0, 0, w, h);
  return { img, w, h, data: cx.getImageData(0, 0, w, h).data };
}

export async function verifyWhiteCorners(dataUrl: string) {
  const { data, w, h } = await pixelsOf(dataUrl);
  return whiteCornerScore(data, w, h);
}

/** Trim near-white borders so the product fills the frame, then
 *  1600x1600 pure-white HD finish (product ~92% of frame). */
export async function trimWhiteAndScale(dataUrl: string): Promise<string> {
  const img = await loadImg(dataUrl);
  const c = document.createElement("canvas");
  c.width = img.naturalWidth; c.height = img.naturalHeight;
  const cx = c.getContext("2d"); if (!cx) return upscaleWhite(dataUrl, 1600);
  cx.fillStyle = "#ffffff"; cx.fillRect(0, 0, c.width, c.height);
  cx.drawImage(img, 0, 0);
  const { data } = cx.getImageData(0, 0, c.width, c.height);
  let minX = c.width, minY = c.height, maxX = -1, maxY = -1;
  for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) {
    if (!isNearWhite(data, (y * c.width + x) * 4)) {
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
    }
  }
  if (maxX < 0) return upscaleWhite(dataUrl, 1600);
  const pad = Math.round(Math.max(maxX - minX, maxY - minY) * 0.02);
  minX = Math.max(0, minX - pad); minY = Math.max(0, minY - pad);
  maxX = Math.min(c.width - 1, maxX + pad); maxY = Math.min(c.height - 1, maxY + pad);
  const out = document.createElement("canvas");
  out.width = maxX - minX + 1; out.height = maxY - minY + 1;
  const ox = out.getContext("2d")!;
  ox.fillStyle = "#ffffff"; ox.fillRect(0, 0, out.width, out.height);
  ox.drawImage(c, minX, minY, out.width, out.height, 0, 0, out.width, out.height);
  return upscaleWhite(out.toDataURL("image/png"), 1600);
}


/** King 2026-12-28 16:54: Gemini quota finished, white bg hoyni.
 * Fast local fallback FIRST (no quota, no server): edge flood-fill
 * background removal on a downscaled mask, composite original pixels
 * (packet text/logo/colour exact — nothing regenerated) on pure
 * white, corner-verify the RAW composite, trim + 1600 full-scale.
 * Complex room/hand bg that flood-fill cannot honestly remove
 * fails verify -> Gemini next -> full-scale original last. Never
 * label a room-bg crop "white bg". */
export function floodFillBgMask(data: Uint8ClampedArray, w: number, h: number) {
  const seed: number[][] = [];
  for (const [sx, sy] of [[0,0],[w-1,0],[0,h-1],[w-1,h-1]]) {
    let r=0,g=0,b=0,n=0;
    for (let y=Math.max(0,sy-2); y<=Math.min(h-1,sy+2); y++)
      for (let x=Math.max(0,sx-2); x<=Math.min(w-1,sx+2); x++) {
        const i=(y*w+x)*4; r+=data[i]; g+=data[i+1]; b+=data[i+2]; n++;
      }
    seed.push([r/n,g/n,b/n]);
  }
  const distSeed = (i:number) => Math.min(...seed.map(([r,g,b]) =>
    (data[i]-r)**2 + (data[i+1]-g)**2 + (data[i+2]-b)**2));
  const mask = new Uint8Array(w*h);
  const queue = new Int32Array(w*h);
  let qh=0, qt=0;
  const push=(p:number)=>{ if(!mask[p]){ mask[p]=1; queue[qt++]=p; } };
  for (let x=0;x<w;x++){ push(x); push((h-1)*w+x); }
  for (let y=0;y<h;y++){ push(y*w); push(y*w+w-1); }
  while (qh<qt) {
    const p=queue[qh++], x=p%w, y=(p/w)|0, i=p*4;
    for (const [nx,ny] of [[x-1,y],[x+1,y],[x,y-1],[x,y+1]]) {
      if (nx<0||ny<0||nx>=w||ny>=h) continue;
      const np=ny*w+nx; if (mask[np]) continue;
      const ni=np*4;
      const step=(data[ni]-data[i])**2+(data[ni+1]-data[i+1])**2+(data[ni+2]-data[i+2])**2;
      if (step<=28*28 && distSeed(ni)<=72*72) push(np);
    }
  }
  return mask;
}

export async function localWhiteBg(original: string):
  Promise<{ dataUrl: string; ms: number; score: number } | null> {
  const t0 = performance.now();
  try {
    const { img, w, h, data } = await pixelsOf(original, 640);
    const mask = floodFillBgMask(data, w, h);
    let bg=0; for (let p=0;p<mask.length;p++) bg+=mask[p];
    const frac = bg/(w*h);
    if (frac < 0.03 || frac > 0.97) return null;
    // Product canvas at original resolution, bg punched out with
    // the upscaled (smoothed) mask, then over pure white.
    const prod=document.createElement("canvas");
    prod.width=img.naturalWidth; prod.height=img.naturalHeight;
    const px=prod.getContext("2d"); if(!px) return null;
    px.drawImage(img,0,0);
    const mc=document.createElement("canvas"); mc.width=w; mc.height=h;
    const mx=mc.getContext("2d"); if(!mx) return null;
    const mimg=mx.createImageData(w,h);
    for (let p=0;p<w*h;p++){ const i=p*4; mimg.data[i]=mimg.data[i+1]=mimg.data[i+2]=255; mimg.data[i+3]=mask[p]?255:0; }
    mx.putImageData(mimg,0,0);
    px.globalCompositeOperation="destination-out";
    try { (px as any).filter="blur(2px)"; } catch {}
    px.drawImage(mc,0,0,prod.width,prod.height);
    try { (px as any).filter="none"; } catch {}
    const out=document.createElement("canvas");
    out.width=prod.width; out.height=prod.height;
    const ox=out.getContext("2d"); if(!ox) return null;
    ox.fillStyle="#ffffff"; ox.fillRect(0,0,out.width,out.height);
    ox.drawImage(prod,0,0);
    const raw=out.toDataURL("image/png");
    const v=await verifyWhiteCorners(raw);
    if (!whiteBgPasses(v)) return null;
    const dataUrl=await trimWhiteAndScale(raw);
    return { dataUrl, ms: Math.round(performance.now()-t0), score: v.score };
  } catch { return null; }
}

/** Full-scale original: trim uniform margins, scale longest side
 * to 1600, original pixels only — no bg claim, text exact. */
export async function fullScaleOriginal(original: string): Promise<string> {
  try {
    const { img, w, h, data } = await pixelsOf(original, 640);
    let r=0,g=0,b=0,n=0;
    for (let x=0;x<w;x++) for (const y of [0,h-1]) { const i=(y*w+x)*4; r+=data[i];g+=data[i+1];b+=data[i+2];n++; }
    for (let y=0;y<h;y++) for (const x of [0,w-1]) { const i=(y*w+x)*4; r+=data[i];g+=data[i+1];b+=data[i+2];n++; }
    r/=n; g/=n; b/=n;
    let minX=w,minY=h,maxX=-1,maxY=-1;
    for (let y=0;y<h;y++) for (let x=0;x<w;x++) {
      const i=(y*w+x)*4;
      const d=(data[i]-r)**2+(data[i+1]-g)**2+(data[i+2]-b)**2;
      if (d>36*36){ if(x<minX)minX=x; if(x>maxX)maxX=x; if(y<minY)minY=y; if(y>maxY)maxY=y; }
    }
    const sx=img.naturalWidth/w, sy=img.naturalHeight/h;
    let cx0=0,cy0=0,cw=img.naturalWidth,ch=img.naturalHeight;
    if (maxX>=0 && (maxX-minX)<w*0.98 || maxY>=0 && (maxY-minY)<h*0.98) {
      const pad=Math.round(Math.max(maxX-minX,maxY-minY)*0.02);
      cx0=Math.max(0,Math.round((minX-pad)*sx)); cy0=Math.max(0,Math.round((minY-pad)*sy));
      cw=Math.min(img.naturalWidth-cx0,Math.round((maxX-minX+1+pad*2)*sx));
      ch=Math.min(img.naturalHeight-cy0,Math.round((maxY-minY+1+pad*2)*sy));
    }
    const scale=1600/Math.max(cw,ch);
    const out=document.createElement("canvas");
    out.width=Math.max(1,Math.round(cw*scale)); out.height=Math.max(1,Math.round(ch*scale));
    const ox=out.getContext("2d"); if(!ox) return original;
    ox.imageSmoothingEnabled=true; (ox as any).imageSmoothingQuality="high";
    ox.drawImage(img,cx0,cy0,cw,ch,0,0,out.width,out.height);
    return out.toDataURL("image/jpeg",0.92);
  } catch { return original; }
}


/** Real segmentation fallback (@imgly background-removal, ISNet
 * quint8) loaded from CDN on demand + preloaded on AI Camera tap.
 * No quota, no account, model cached by the WebView after first
 * download. Original pixels kept (text/logo exact), composite on
 * white, corner-verify, trim + 1600. Seconds, not milliseconds —
 * first run includes model download. */
const IMGLY_URL = "https://unpkg.com/@imgly/background-removal@1.7.0/dist/index.mjs";
let imglyMod: any = null;
async function loadImgly() {
  if (!imglyMod)
    imglyMod = await (Function("u", "return import(u)") as any)(IMGLY_URL);
  return imglyMod;
}
export function preloadImgly() {
  void loadImgly().then((m) => m?.preload?.({ model: "isnet_quint8" })).catch(() => {});
}
export async function imglyWhiteBg(original: string, onStatus?: (s: string) => void):
  Promise<{ dataUrl: string; ms: number; score: number } | null> {
  const t0 = performance.now();
  try {
    const mod = await loadImgly();
    const blob = await (await fetch(original)).blob();
    const cut: Blob = await Promise.race([
      mod.removeBackground(blob, {
        model: "isnet_quint8",
        output: { format: "image/png", quality: 1 },
        progress: (key: string, cur: number, tot: number) => {
          if (tot > 0) onStatus?.(`White bg model load hocche ${Math.round((cur / tot) * 100)}%…`);
        },
      }),
      new Promise((_, rej) => setTimeout(() => rej(new Error("imgly timeout")), 120_000)),
    ]) as Blob;
    const cutUrl = await new Promise<string>((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result || ""));
      r.onerror = reject; r.readAsDataURL(cut);
    });
    const img = await loadImg(cutUrl);
    const out = document.createElement("canvas");
    out.width = img.naturalWidth; out.height = img.naturalHeight;
    const ox = out.getContext("2d"); if (!ox) return null;
    ox.fillStyle = "#ffffff"; ox.fillRect(0, 0, out.width, out.height);
    ox.drawImage(img, 0, 0);
    const raw = out.toDataURL("image/png");
    const v = await verifyWhiteCorners(raw);
    if (!whiteBgPasses(v)) return null;
    const dataUrl = await trimWhiteAndScale(raw);
    return { dataUrl, ms: Math.round(performance.now() - t0), score: v.score };
  } catch { return null; }
}

/** Wake the AI enhance service early (AI Camera tap) so the
 *  enhance call does not eat the cold-start. Fire-and-forget. */
export function preloadAiModel() {
  if (!AI_WHITE_BG_AUTO) return; // white bg off: AI server jagano lagbe na
  // Loop-ping until the sleeping AI service returns real health
  // JSON (deduped in wakeAiServer) — one ping was not enough.
  void wakeAiServer();
  preloadImgly(); // warm bg-removal model before pic submit (King speed)
}

/** Detail-only AI Camera (white bg OFF): packet text read kore detail
 *  fill kore, pic original tai thake. Enhance/Nano Banana call hoi na,
 *  tai sleeping AI server er jonno wait o lage na. */
export async function aiCameraDetailOnly(
  original: string, onStatus?: (s: string) => void,
  onDetails?: (d: any) => void,
): Promise<{ processed: string; details: any; note: string; score: number; kind: string }> {
  onStatus?.("Product detail portese… white bg OFF, original pic use hobe");
  const details = await readProductDetails(original, (n, sec) =>
    onStatus?.(`Detail ekbar hoyni — ${sec}s pore abar try hocche (${n}/3)…`)).catch(() => null);
  if (details) onDetails?.(details);
  return {
    processed: "", details, score: 0, kind: "",
    note: details
      ? "✅ Detail ready — original pic use hobe (white bg OFF)"
      : "⚠ Detail paowa jai nai — original pic use hobe, detail nije likho (white bg OFF)",
  };
}

export type EnhanceFn = (dataUrl: string, strict: boolean) =>
  Promise<{ dataUrl: string; details: any }>;

/** Server-only AI Camera. `enhance` is injected by the page (api()
 *  with staff auth). Verify-before-padding + one strict retry +
 *  honest failure. Details fall back to visual-search only. */
export async function aiCameraServer(
  original: string, enhance: EnhanceFn, onStatus?: (s: string) => void,
  onDetails?: (d: any) => void,
): Promise<{ processed: string; details: any; note: string; score: number; kind: string }> {
  // King 2026-12-25 night: white bg >1min lagleo product detail age
  // pore fill hobe. Detail read (main server visual-search, awake)
  // enhance/wake er SATHE parallel chole — enhance slow/fail holeo
  // onDetails diye detail panel/form agei boshe jai. Enhance er
  // richer detail pore ashle seta final hobe.
  const fastDetails = readProductDetails(original).then((d) => {
    if (d) onDetails?.(d);
    return d;
  }).catch(() => null);
  onStatus?.("White bg hocche (fast)… detail parallel portese, wait lagbe na");
  const local = await localWhiteBg(original);
  if (local) {
    return {
      processed: local.dataUrl, details: null, score: local.score, kind: "white",
      note: `✅ White bg hoise (${local.ms}ms, corner ${Math.round(local.score * 100)}% sada, full-scale) — packet lekha original tai ache, check kore Use all chapao`,
    };
  }
  onStatus?.("White bg model diye hocche… detail parallel portese");
  const seg = await imglyWhiteBg(original, onStatus);
  if (seg) {
    return {
      processed: seg.dataUrl, details: null, score: seg.score, kind: "white",
      note: `✅ White bg hoise (${(seg.ms / 1000).toFixed(1)}s, corner ${Math.round(seg.score * 100)}% sada, full-scale) — packet lekha original tai ache, check kore Use all chapao`,
    };
  }
  onStatus?.("Model white bg hoyni — Nano Banana try hocche, detail parallel portese");
  let details: any = null;
  let lastScore = 0;
  let lastError = "";
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      if (attempt === 2) onStatus?.("White bg perfect hoyni, abar try hocche…");
      const r = await enhance(original, attempt === 2);
      if (r.details) details = r.details;
      if (!r.dataUrl) { lastError = "AI server pic dey nai"; continue; }
      const v = await verifyWhiteCorners(r.dataUrl);
      lastScore = v.score;
      if (whiteBgPasses(v)) {
        const processed = await trimWhiteAndScale(r.dataUrl);
        if (!details) details = await fastDetails;
        return {
          processed, details, score: v.score, kind: "white",
          note: `✅ Nano Banana white bg hoise (corner ${Math.round(v.score * 100)}% sada) — check kore Use all chapao`,
        };
      }
      lastError = `bg puropuri sada hoyni (corner ${Math.round(v.score * 100)}%)`;
    } catch (e: any) {
      lastError = String(e?.message || e || "AI server fail");
      if (e?.details) details = e.details;
      // Quota / auth errors will not heal on an immediate retry.
      if (e?.status === 429 || e?.status === 401 || e?.status === 403) break;
    }
  }
  if (!details) details = await fastDetails;
  const full = await fullScaleOriginal(original);
  return {
    processed: full, details, score: lastScore, kind: "fullscale",
    note: `⚠ White bg hoyni — ${lastError.slice(0, 120)}. Full-scale original ready (boro pic, lekha exact) — Original o select kora jabe. Fake white bg deya hobe na.`,
  };
}

/** Fast detail-only read: main server visual-search (Gemini vision),
 *  independent of the AI enhance service + Nano Banana image gen.
 *  King 2026-12-26: No.1 tea paste — pic add hoise, detail form-e
 *  ashe nai (name faka, "Enter the product name"). Root cause: this
 *  read was ONE-SHOT. visual-search is rate-limited 6/min/IP and
 *  Gemini itself can 429/timeout; any single failure returned null
 *  and the form stayed empty forever, no retry. Fix: retry up to
 *  3 attempts with backoff (honouring Retry-After), also when the
 *  server answers without a Gemini analysis. Bounded overall. */
export async function readProductDetails(
  dataUrl: string, onRetry?: (attempt: number, waitSec: number) => void,
) {
  const waits = [12_000, 28_000]; // rate window is 60s; 2nd wait clears it
  for (let attempt = 1; attempt <= 3; attempt++) {
    let retryAfterMs = 0;
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 60_000);
      try {
        const r = await fetch(`${API}/api/products/visual-search`, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ image: dataUrl }), signal: ctrl.signal,
        });
        const ra = Number(r.headers.get("retry-after"));
        if (Number.isFinite(ra) && ra > 0) retryAfterMs = Math.min(ra * 1000, 65_000);
        const j = await r.json().catch(() => null);
        const details = detailsFromAnalysis(j?.analysis);
        if (details?.name) return details;
        // 400 = pic itself rejected; retrying the same bytes won't heal.
        if (r.status === 400) return null;
      } finally { clearTimeout(timer); }
    } catch { /* network/abort: retry below */ }
    if (attempt < 3) {
      const wait = Math.max(waits[attempt - 1], retryAfterMs);
      onRetry?.(attempt + 1, Math.round(wait / 1000));
      await new Promise(res => setTimeout(res, wait));
    }
  }
  return null;
}
