// King 2026-12-28: "Bg white kore na kno??" — phone-side ISNet route
// silently failed: first run downloads ~42MB model + ~11MB WASM into
// the Android WebView on 4G, threaded WASM needs cross-origin
// isolation the panels do not have, and the 120s timeout + silent
// catch meant King only ever saw the Gemini-quota message.
// Fix: segmentation runs on THIS server (Vercel function), phone
// downloads nothing. RMBG-1.4 quantized (44MB) + onnxruntime-web WASM
// bundle (~13MB) are fetched once per warm instance into /tmp and
// cached; inference measured ~13s single-thread WASM. Original
// pixels are kept (packet text/logo exact — nothing regenerated),
// conservative commercial enhancement is applied to those pixels,
// composite on pure white #FFFFFF with a natural soft shadow,
// corner-verified before it may be labelled white bg.
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
// @ts-ignore - pure-JS codecs, no bundled types
import jpeg from "jpeg-js";
// @ts-ignore - pure-JS codec, no bundled types
import { PNG } from "pngjs";

export interface WhiteBgResult {
  ok: boolean; dataUrl?: string; provider?: string; ms?: number;
  score?: number; reason?: string;
}

const ASSET_DIR = path.join(os.tmpdir(), "firoza-wbg-v1");
const ASSETS: { name: string; url: string; minBytes: number }[] = [
  { name: "ort.wasm.bundle.min.mjs", minBytes: 10_000,
    url: "https://unpkg.com/onnxruntime-web@1.21.0/dist/ort.wasm.bundle.min.mjs" },
  { name: "ort-wasm-simd-threaded.mjs", minBytes: 10_000,
    url: "https://unpkg.com/onnxruntime-web@1.21.0/dist/ort-wasm-simd-threaded.mjs" },
  { name: "ort-wasm-simd-threaded.wasm", minBytes: 5_000_000,
    url: "https://unpkg.com/onnxruntime-web@1.21.0/dist/ort-wasm-simd-threaded.wasm" },
  { name: "rmbg-1.4-quantized.onnx", minBytes: 20_000_000,
    url: "https://huggingface.co/briaai/RMBG-1.4/resolve/main/onnx/model_quantized.onnx" },
];

async function fetchAsset(a: (typeof ASSETS)[number]): Promise<string> {
  const dest = path.join(ASSET_DIR, a.name);
  try {
    if (fs.statSync(dest).size >= a.minBytes) return dest;
  } catch { /* download below */ }
  fs.mkdirSync(ASSET_DIR, { recursive: true });
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 45_000);
  try {
    const r = await fetch(a.url, { signal: ctrl.signal, redirect: "follow" });
    if (!r.ok) throw new Error(`${a.name} download HTTP ${r.status}`);
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length < a.minBytes) throw new Error(`${a.name} download too small (${buf.length})`);
    const tmp = `${dest}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, buf);
    fs.renameSync(tmp, dest);
    return dest;
  } finally { clearTimeout(timer); }
}

let sessionPromise: Promise<any> | null = null;
export function warmWhiteBgModel(): Promise<any> {
  if (!sessionPromise) {
    sessionPromise = (async () => {
      const [bundle, , , model] = await Promise.all(ASSETS.map(fetchAsset));
      // Dynamic import of the downloaded ESM bundle; webpack/Vercel
      // must not try to resolve it at build time.
      const ort: any = await (Function("u", "return import(u)") as any)(
        `file://${bundle}`);
      // King P10 2026-12-29 speed: measured locally 15.4s single-thread
      // -> 12.2s with 4 threads + parallel execution + graph opt (~20%).
      // Model input is FIXED 1024x1024 (768/512 rejected by the graph),
      // so smaller-input speedup is impossible with RMBG-1.4.
      ort.env.wasm.numThreads = Math.max(1, Math.min(4, os.cpus().length || 1));
      ort.env.wasm.wasmPaths = `${ASSET_DIR}/`;
      const modelBuf = fs.readFileSync(model);
      let session: any;
      try {
        session = await ort.InferenceSession.create(modelBuf, {
          executionProviders: ["wasm"],
          graphOptimizationLevel: "all",
          executionMode: "parallel",
        });
      } catch {
        ort.env.wasm.numThreads = 1;
        session = await ort.InferenceSession.create(modelBuf,
          { executionProviders: ["wasm"] });
      }
      return { ort, session };
    })().catch((e) => { sessionPromise = null; throw e; });
  }
  return sessionPromise;
}

export interface RgbaImage { width: number; height: number; data: Uint8ClampedArray }

export function decodeImage(dataUrl: any): RgbaImage | null {
  const m = typeof dataUrl === "string"
    ? dataUrl.match(/^data:image\/(png|jpe?g);base64,([A-Za-z0-9+/=\s]+)$/) : null;
  if (!m) return null;
  const buf = Buffer.from(m[2].replace(/\s/g, ""), "base64");
  if (buf.length > 8_000_000) return null;
  try {
    if (m[1] === "png") {
      const png = PNG.sync.read(buf);
      return { width: png.width, height: png.height, data: new Uint8ClampedArray(png.data) };
    }
    const raw = jpeg.decode(buf, { useTArray: true });
    return { width: raw.width, height: raw.height, data: new Uint8ClampedArray(raw.data) };
  } catch { return null; }
}

/** Phone pic 3000-4000px hole 1600 te namiye nao — output emnitei
 *  1600x1600, boro pixel loop sudhu somoy khay, quality bare na. */
export function downscaleImage(img: RgbaImage, maxDim = 1600): RgbaImage {
  const { width: w, height: h } = img;
  if (Math.max(w, h) <= maxDim) return img;
  const scale = maxDim / Math.max(w, h);
  const dw = Math.max(1, Math.round(w * scale)), dh = Math.max(1, Math.round(h * scale));
  const out = new Uint8ClampedArray(dw * dh * 4);
  for (let y = 0; y < dh; y++) for (let x = 0; x < dw; x++) {
    const fx = x / scale, fy = y / scale;
    const x0 = Math.min(w - 2, Math.floor(fx)), y0 = Math.min(h - 2, Math.floor(fy));
    const tx = Math.min(1, fx - x0), ty = Math.min(1, fy - y0);
    const o = (y * dw + x) * 4;
    for (let c = 0; c < 4; c++) {
      const v = img.data[(y0 * w + x0) * 4 + c] * (1 - tx) * (1 - ty) +
        img.data[(y0 * w + x0 + 1) * 4 + c] * tx * (1 - ty) +
        img.data[((y0 + 1) * w + x0) * 4 + c] * (1 - tx) * ty +
        img.data[((y0 + 1) * w + x0 + 1) * 4 + c] * tx * ty;
      out[o + c] = v;
    }
  }
  return { width: dw, height: dh, data: out };
}

const clamp255 = (v: number) => v < 0 ? 0 : v > 255 ? 255 : v;

/** King 2026-12-29 "Tmr moto koro": chat-edit er kachakachi commercial
 *  finish, kintu ORIGINAL pixel er upor-e — kichu redraw/fabricate na,
 *  label/logo/lekha geometry ekdom oporibortito.
 *  Pipeline: (1) white-balance — bright neutral pixel thakle white-patch,
 *  naile gray-world, damped jate asol rong na palte; (2) auto-levels
 *  (0.5%/99.5% percentile, soft-blend, highlight clip na); (3) exposure
 *  gamma + soft S-curve; (4) vibrance — dull rong beshi, already-vivid
 *  rong kom (neon hobe na); (5) mild edge-preserving denoise, tarpor
 *  threshold unsharp label/lekha clear er jonno. */
export function enhanceProductPixels(img: RgbaImage, alpha: Float32Array): RgbaImage {
  const { width: w, height: h } = img;
  const out = new Uint8ClampedArray(img.data);
  let sr = 0, sg = 0, sb = 0, n = 0;
  let wr = 0, wg = 0, wb = 0, wn = 0; // bright neutral (white-patch)
  const hist = new Float64Array(256);
  for (let p = 0; p < w * h; p++) {
    if (alpha[p] < 0.6) continue;
    const i = p * 4, r = out[i], g = out[i + 1], b = out[i + 2];
    sr += r; sg += g; sb += b; n++;
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    hist[Math.min(255, Math.round(lum))]++;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    if (lum > 175 && mx > 0 && (mx - mn) / mx < 0.40) { wr += r; wg += g; wb += b; wn++; }
  }
  if (!n) return { width: w, height: h, data: out };
  // (1) White balance, damped 0.65 — holud alo kombe, rong palte na.
  const useWhite = wn > n * 0.02;
  const mr = (useWhite ? wr / wn : sr / n), mg = (useWhite ? wg / wn : sg / n),
        mb = (useWhite ? wb / wn : sb / n);
  const target = (mr + mg + mb) / 3;
  // Neutral pixel na thakle gray-world product er asol rong kei
  // neutral baniye felte pare — tokhon onek halka kore dao.
  const wbStrength = useWhite ? 0.65 : 0.22;
  const wbClamp = useWhite ? 0.16 : 0.06;
  const gain = (m: number) => Math.min(1 + wbClamp, Math.max(1 - wbClamp,
    Math.pow(target / Math.max(1, m), wbStrength)));
  let gr = gain(mr), gg = gain(mg), gb = gain(mb);
  const gNorm = Math.cbrt(gr * gg * gb); gr /= gNorm; gg /= gNorm; gb /= gNorm;
  // (2) Auto-levels percentile (product pixel only).
  const pct = (q: number) => {
    let acc = 0; const need = n * q;
    for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= need) return v; }
    return 255;
  };
  // beshi lo = product er kalo rong, haze na — cap 18
  const lo = Math.min(18, pct(0.005)), hi = Math.max(205, pct(0.995));
  const levelScale = hi > lo + 40 ? Math.min(1.28, 255 / (hi - lo)) : 1;
  // (3) Exposure gamma: mean lum target ~122, mild clamp.
  const meanLum = (sr * 0.299 + sg * 0.587 + sb * 0.114) / n;
  const gammaExpRaw = Math.log(122 / 255) / Math.log(Math.max(20, meanLum) / 255);
  // Sudhu ondhokar pic ujjol hobe; ujjol pic pray oporibortito.
  const gammaExp = meanLum < 112
    ? Math.min(1, Math.max(0.84, 1 + (gammaExpRaw - 1) * 0.55))
    : meanLum > 190 ? 1.03 : 1;
  const tone = (v: number) => {
    let x = v * 0.5 + (v - lo) * levelScale * 0.5; // soft auto-levels blend
    x = 255 * Math.pow(Math.min(1, Math.max(0, x / 255)), gammaExp);
    // soft S-curve, highlight soft-clip (sada label ure jabe na)
    x = x + Math.sin((x / 255 - 0.5) * Math.PI) * 4 + Math.pow(1 - x / 255, 2) * 6; // halka S + shadow lift, kalo crush na
    if (x > 238) x = 238 + (x - 238) * 0.45;
    return x;
  };
  for (let p = 0; p < w * h; p++) {
    if (alpha[p] < 0.05) continue;
    const i = p * 4;
    let r = tone(out[i] * gr), g = tone(out[i + 1] * gg), b = tone(out[i + 2] * gb);
    // (4) Vibrance: dull colour boost, vivid colour protected.
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    const sat = mx > 0 ? (mx - mn) / mx : 0;
    const vib = 1 + 0.14 * Math.pow(1 - sat, 1.5) * (sat > 0.04 ? 1 : 0.25);
    const y = 0.299 * r + 0.587 * g + 0.114 * b;
    out[i] = clamp255(y + (r - y) * vib);
    out[i + 1] = clamp255(y + (g - y) * vib);
    out[i + 2] = clamp255(y + (b - y) * vib);
  }
  // (5a) Mild edge-preserving denoise: flat jaigai blend, edge/lekha te na.
  const den = new Uint8ClampedArray(out);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const p = y * w + x;
    if (alpha[p] < 0.6) continue;
    const i = p * 4;
    for (let c = 0; c < 3; c++) {
      let sum = 0, wsum = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const v = out[((y + dy) * w + x + dx) * 4 + c];
        const d = Math.abs(v - out[i + c]);
        const wt = d < 12 ? 1 : d < 28 ? 0.35 : 0.05; // edge hole weight kom
        sum += v * wt; wsum += wt;
      }
      den[i + c] = clamp255(out[i + c] * 0.65 + (sum / wsum) * 0.35);
    }
  }
  // (5b) Threshold unsharp — label/lekha clear, flat jaigai noise barbe na.
  const src = den;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const p = y * w + x;
    if (alpha[p] < 0.6) continue;
    const i = p * 4;
    for (let c = 0; c < 3; c++) {
      let blur = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++)
        blur += src[((y + dy) * w + x + dx) * 4 + c];
      blur /= 9;
      const diff = src[i + c] - blur;
      out[i + c] = clamp255(src[i + c] + (Math.abs(diff) > 4 ? 0.35 * diff : 0));
    }
  }
  return { width: w, height: h, data: out };
}

/** Final composite sharpen (resize er blur katano): separable gaussian
 *  unsharp sudhu product bbox er vitore, alpha-mask diye sada bg/shadow
 *  te halo hobe na. */
export function sharpenComposite(img: RgbaImage, mask: Float32Array,
    x0: number, y0: number, x1: number, y1: number) {
  const { width: w, height: h, data } = img;
  const bw = x1 - x0, bh = y1 - y0;
  if (bw < 8 || bh < 8) return;
  const src = new Uint8ClampedArray(data);
  const tmp = new Float32Array(bw * bh * 3);
  const K = [1, 4, 6, 4, 1]; // gaussian sigma~1
  for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++)
    for (let c = 0; c < 3; c++) {
      let sum = 0;
      for (let k = -2; k <= 2; k++) {
        const xx = Math.min(w - 1, Math.max(0, x0 + x + k));
        sum += src[((y0 + y) * w + xx) * 4 + c] * K[k + 2];
      }
      tmp[(y * bw + x) * 3 + c] = sum / 16;
    }
  for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
    const px = x0 + x, py = y0 + y, p = py * w + px;
    if (mask[p] < 0.92) continue; // edge pixel e halo na
    const i = p * 4;
    for (let c = 0; c < 3; c++) {
      let blur = 0;
      for (let k = -2; k <= 2; k++) {
        const yy = Math.min(bh - 1, Math.max(0, y + k));
        blur += tmp[(yy * bw + x) * 3 + c] * K[k + 2];
      }
      blur /= 16;
      const diff = src[i + c] - blur;
      data[i + c] = clamp255(src[i + c] + (Math.abs(diff) > 3.5 ? 0.35 * diff : 0));
    }
  }
}

/** Keep the product, drop stray islands (rubber bands, shelf bits):
 *  connected components on a downscaled alpha grid. */
export function cleanAlpha(alpha: Float32Array, w: number, h: number): Float32Array {
  const gw = Math.min(256, w), gh = Math.max(1, Math.round(gw * h / w));
  const grid = new Uint8Array(gw * gh);
  for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) {
    const x = Math.min(w - 1, Math.floor(gx * w / gw)), y = Math.min(h - 1, Math.floor(gy * h / gh));
    grid[gy * gw + gx] = alpha[y * w + x] > 0.5 ? 1 : 0;
  }
  const comp = new Int32Array(gw * gh).fill(-1);
  const sizes: number[] = [];
  for (let s = 0; s < gw * gh; s++) {
    if (!grid[s] || comp[s] >= 0) continue;
    const id = sizes.length; let size = 0;
    const stack = [s]; comp[s] = id;
    while (stack.length) {
      const p = stack.pop()!; size++;
      const x = p % gw, y = (p / gw) | 0;
      for (const [nx, ny] of [[x-1,y],[x+1,y],[x,y-1],[x,y+1]]) {
        if (nx < 0 || ny < 0 || nx >= gw || ny >= gh) continue;
        const np = ny * gw + nx;
        if (grid[np] && comp[np] < 0) { comp[np] = id; stack.push(np); }
      }
    }
    sizes.push(size);
  }
  if (!sizes.length) return alpha;
  const largest = Math.max(...sizes);
  const keep = new Set(sizes.map((s, i) => s >= Math.max(8, largest * 0.04) ? i : -1).filter((i) => i >= 0));
  // King P10 2026-12-29 finger cleanup: angul product er sathe soru
  // neck diye lege thakle ek component hoye jay, island-clean e jay na.
  // Grid 1 cell erode korle soru neck bhenge jay; boro seed gula 1 cell dilate (opening) korle product pura
  // fire ashe, kintu bhanga neck er opare angul fragment fire ashe na.
  const eroded = new Uint8Array(gw * gh);
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
    if (!grid[y * gw + x]) continue;
    let ok = 1;
    for (const [nx, ny] of [[x-1,y],[x+1,y],[x,y-1],[x,y+1]])
      if (nx < 0 || ny < 0 || nx >= gw || ny >= gh || !grid[ny * gw + nx]) { ok = 0; break; }
    eroded[y * gw + x] = ok;
  }
  const seedComp = new Int32Array(gw * gh).fill(-1);
  const seedSizes: number[] = [];
  for (let s0 = 0; s0 < gw * gh; s0++) {
    if (!eroded[s0] || seedComp[s0] >= 0) continue;
    const id = seedSizes.length; let size = 0;
    const stack = [s0]; seedComp[s0] = id;
    while (stack.length) {
      const p = stack.pop()!; size++;
      const x = p % gw, y = (p / gw) | 0;
      for (const [nx, ny] of [[x-1,y],[x+1,y],[x,y-1],[x,y+1]]) {
        if (nx < 0 || ny < 0 || nx >= gw || ny >= gh) continue;
        const np = ny * gw + nx;
        if (eroded[np] && seedComp[np] < 0) { seedComp[np] = id; stack.push(np); }
      }
    }
    seedSizes.push(size);
  }
  const keptGrid = new Uint8Array(gw * gh);
  if (seedSizes.length) {
    const largestSeed = Math.max(...seedSizes);
    // Angul sadharonoto chobir kinara (border) theke dhoke. Border
    // chowa seed jodi sobcheye boro seed na hoy ar tar 35% er choto
    // hoy, oita angul fragment — fele dao. Product nije border chuleo
    // sobcheye boro bole theke jay.
    const seedBorder = new Array(seedSizes.length).fill(false);
    for (let p = 0; p < gw * gh; p++) {
      if (seedComp[p] < 0) continue;
      const x = p % gw, y = (p / gw) | 0;
      if (x <= 1 || y <= 1 || x >= gw - 2 || y >= gh - 2) seedBorder[seedComp[p]] = true; // erosion e 1 cell sore, tai 1 cell margin
    }
    const keepSeed = new Set(seedSizes.map((s, i) =>
      s >= Math.max(8, largestSeed * 0.04) &&
      !(seedBorder[i] && s < largestSeed && s < largestSeed * 0.35) ? i : -1)
      .filter((i) => i >= 0));
    // Opening: seed 1 cell dilate kore product er asol map fire ano.
    // Full flood-fill na — tahole neck diye angul-o fire asto.
    for (let p = 0; p < gw * gh; p++) {
      if (!(seedComp[p] >= 0 && keepSeed.has(seedComp[p]))) continue;
      const x = p % gw, y = (p / gw) | 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= gw || ny >= gh) continue;
        if (grid[ny * gw + nx]) keptGrid[ny * gw + nx] = 1;
      }
    }
  } else {
    // Pura product-i soru (pen/straw): erosion e sob muche gele
    // ager component rule-i thakbe, product harabe na.
    for (let p = 0; p < gw * gh; p++)
      if (comp[p] >= 0 && keep.has(comp[p])) keptGrid[p] = 1;
  }
  const out = new Float32Array(alpha);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const gx = Math.min(gw - 1, Math.floor(x * gw / w)), gy = Math.min(gh - 1, Math.floor(y * gh / h));
    if (!keptGrid[gy * gw + gx]) out[y * w + x] = 0;
  }
  return out;
}

const isNearWhite = (d: Uint8ClampedArray, i: number) =>
  d[i] >= 242 && d[i + 1] >= 242 && d[i + 2] >= 242 &&
  Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]) <= 10;

export function whiteCornerScore(img: RgbaImage) {
  const { width: w, height: h, data } = img;
  const s = Math.max(2, Math.round(Math.min(w, h) * 0.08));
  const region = (x0: number, y0: number) => {
    let white = 0, total = 0;
    for (let y = y0; y < Math.min(h, y0 + s); y++)
      for (let x = x0; x < Math.min(w, x0 + s); x++) {
        total++; if (isNearWhite(data, (y * w + x) * 4)) white++;
      }
    return total ? white / total : 0;
  };
  const corners = [region(0,0), region(w-s,0), region(0,h-s), region(w-s,h-s),
    region(0, Math.round(h/2 - s/2)), region(w-s, Math.round(h/2 - s/2))];
  return { score: corners.reduce((a,b) => a+b, 0) / corners.length, min: Math.min(...corners) };
}

/** Composite enhanced product on pure white 2400x2400 (King high-scale), full-scale
 *  (~92% frame), natural soft shadow under the product only. */
export function compositeWhite(img: RgbaImage, alphaIn: Float32Array, size = 1600): RgbaImage {
  const { width: w, height: h } = img;
  const alpha = cleanAlpha(alphaIn, w, h);
  const enhanced = enhanceProductPixels(img, alpha);
  let minX = w, minY = h, maxX = -1, maxY = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++)
    if (alpha[y * w + x] > 0.08) {
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
    }
  const out: RgbaImage = { width: size, height: size, data: new Uint8ClampedArray(size * size * 4).fill(255) };
  if (maxX < 0) return out;
  const bw = maxX - minX + 1, bh = maxY - minY + 1;
  const scale = Math.min((size * 0.92) / bw, (size * 0.88) / bh);
  const dw = Math.max(1, Math.round(bw * scale)), dh = Math.max(1, Math.round(bh * scale));
  const ox = Math.round((size - dw) / 2), oy = Math.round((size - dh) / 2) - Math.round(size * 0.015);
  // Soft shadow: blurred silhouette, offset down, low opacity.
  const shadow = new Float32Array(size * size);
  for (let y = 0; y < dh; y++) for (let x = 0; x < dw; x++) {
    const sx = minX + Math.min(bw - 1, Math.floor(x / scale));
    const sy = minY + Math.min(bh - 1, Math.floor(y / scale));
    const a = alpha[sy * w + sx];
    const px = ox + x, py = oy + y + Math.round(size * 0.018);
    if (px >= 0 && px < size && py >= 0 && py < size) shadow[py * size + px] = Math.max(shadow[py * size + px], a);
  }
  const blurR = Math.max(4, Math.round(size * 0.012));
  const tmp = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let sum = 0, cnt = 0;
    for (let dx = -blurR; dx <= blurR; dx += 4) {
      const nx = x + dx; if (nx < 0 || nx >= size) continue;
      sum += shadow[y * size + nx]; cnt++;
    }
    tmp[y * size + x] = sum / cnt;
  }
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let sum = 0, cnt = 0;
    for (let dy = -blurR; dy <= blurR; dy += 4) {
      const ny = y + dy; if (ny < 0 || ny >= size) continue;
      sum += tmp[ny * size + x]; cnt++;
    }
    const a = (sum / cnt) * 0.20;
    if (a > 0.003) {
      const i = (y * size + x) * 4, v = Math.round(255 * (1 - a));
      out.data[i] = out.data[i + 1] = out.data[i + 2] = v;
    }
  }
  const mask = new Float32Array(size * size);
  // Product, bilinear, original (enhanced) pixels.
  for (let y = 0; y < dh; y++) for (let x = 0; x < dw; x++) {
    const fx = minX + x / scale, fy = minY + y / scale;
    const x0 = Math.min(w - 2, Math.max(0, Math.floor(fx))), y0 = Math.min(h - 2, Math.max(0, Math.floor(fy)));
    const tx = Math.min(1, Math.max(0, fx - x0)), ty = Math.min(1, Math.max(0, fy - y0));
    const sample = (xx: number, yy: number, c: number) => enhanced.data[(yy * w + xx) * 4 + c];
    const aSample = (xx: number, yy: number) => alpha[yy * w + xx];
    const a = aSample(x0,y0)*(1-tx)*(1-ty) + aSample(x0+1,y0)*tx*(1-ty) +
              aSample(x0,y0+1)*(1-tx)*ty + aSample(x0+1,y0+1)*tx*ty;
    if (a < 0.004) continue;
    const px = ox + x, py = oy + y;
    if (px < 0 || px >= size || py < 0 || py >= size) continue;
    const i = (py * size + px) * 4;
    for (let c = 0; c < 3; c++) {
      const v = sample(x0,y0,c)*(1-tx)*(1-ty) + sample(x0+1,y0,c)*tx*(1-ty) +
                sample(x0,y0+1,c)*(1-tx)*ty + sample(x0+1,y0+1,c)*tx*ty;
      out.data[i + c] = clamp255(v * a + out.data[i + c] * (1 - a));
    }
    out.data[i + 3] = 255;
    mask[py * size + px] = a;
  }
  sharpenComposite(out, mask, Math.max(0, ox), Math.max(0, oy),
    Math.min(size, ox + dw), Math.min(size, oy + dh));
  return out;
}

export async function whiteBgWithModel(dataUrl: any): Promise<WhiteBgResult> {
  const t0 = Date.now();
  const decoded = decodeImage(dataUrl);
  const img = decoded ? downscaleImage(decoded, 2400) : null;
  if (!img) return { ok: false, reason: "model route: pic JPG/PNG na (webp hole client jpeg pathay)" };
  if (img.width < 40 || img.height < 40) return { ok: false, reason: "model route: pic onek choto" };
  try {
    const { ort, session } = await warmWhiteBgModel();
    const S = 1024;
    const data = new Float32Array(3 * S * S);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const sx = Math.min(img.width - 1, Math.floor(x * img.width / S));
      const sy = Math.min(img.height - 1, Math.floor(y * img.height / S));
      const i = (sy * img.width + sx) * 4, p = y * S + x;
      data[p] = img.data[i] / 255 - 0.5;
      data[S * S + p] = img.data[i + 1] / 255 - 0.5;
      data[2 * S * S + p] = img.data[i + 2] / 255 - 0.5;
    }
    const out = await session.run({
      [session.inputNames[0]]: new ort.Tensor("float32", data, [1, 3, S, S]),
    });
    const mask = out[session.outputNames[0]].data as Float32Array;
    const alpha = new Float32Array(img.width * img.height);
    let fg = 0;
    for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) {
      const mx = Math.min(S - 1, Math.floor(x * S / img.width));
      const my = Math.min(S - 1, Math.floor(y * S / img.height));
      const m = Math.min(1, Math.max(0, mask[my * S + mx]));
      const a = Math.min(1, Math.max(0, (m - 0.06) / 0.88));
      alpha[y * img.width + x] = a;
      if (a > 0.5) fg++;
    }
    const frac = fg / (img.width * img.height);
    if (frac < 0.01 || frac > 0.92)
      return { ok: false, reason: `model route: product mask paowa jai nai (${Math.round(frac * 100)}%)` };
    const composed = compositeWhite(img, alpha, 2400) // King 2026-12-29: high-scale 2400 master, CDN display te choto WebP convert kore;
    const v = whiteCornerScore(composed);
    if (!(v.score >= 0.95 && v.min >= 0.8))
      return { ok: false, reason: `model route: corner sada hoyni (${Math.round(v.score * 100)}%)` };
    const encoded = jpeg.encode(
      { width: composed.width, height: composed.height, data: Buffer.from(composed.data) }, 92);
    return {
      ok: true, provider: "rmbg-model", ms: Date.now() - t0, score: v.score,
      dataUrl: `data:image/jpeg;base64,${Buffer.from(encoded.data).toString("base64")}`,
    };
  } catch (e: any) {
    console.error("white-bg model error", String(e?.message || e).slice(0, 200));
    return { ok: false, reason: `model route fail: ${String(e?.message || e).slice(0, 100)}` };
  }
}
