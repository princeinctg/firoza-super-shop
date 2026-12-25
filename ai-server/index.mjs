// Firoza AI Camera — AI-only microservice (second Render, owner account).
// Only POST /api/admin/product-image/enhance + GET /api/health.
// No MongoDB, no seed, no cron, no order/login logic.
// Auth: verifies existing Admin/Operator JWT (HS256, same JWT_SECRET
// entered only in Render dashboard) and requires staff role claim.
// Gemini key stays server-side, never logged. Failure = honest error,
// never a fake white-bg image. Zero dependencies (Node >=20).
import http from "node:http";
import crypto from "node:crypto";
import { pathToFileURL } from "node:url";

const PROMPT = `Edit this product photo for an e-commerce shop.
Remove the hand, table, shop and every background object completely.
Place the single product upright, centered, full-scale (product height about 92% of the frame, small even margin) on a PURE WHITE #FFFFFF background.
All four corners and every edge of the output must be pure white #FFFFFF — no room, no door, no shadow gradient, no grey vignette.
Keep the product packaging, brand name, all label text, logo, colours and shape EXACTLY as in the original photo. Do not invent, change or translate any text.
Enhance sharpness and lighting so it looks like a clean HD commercial product photo. Output only the edited image.`;
const STRICT_PROMPT = PROMPT + `
STRICT RETRY: the previous edit still showed background. Erase EVERYTHING that is not the product itself. The background must be flat pure white #FFFFFF in every corner and along every edge, like a studio packshot. If any hand, room, door, table or shadow remains, the image is wrong.`;

const EXTRACT_PROMPT = `Read this product packet photo carefully (OCR + vision). Return ONLY JSON, no markdown:
{"name":"full product name including variant/flavour and weight/volume e.g. Brand Product Variant 57gm","brand":"","category":"exactly one of: Chocolate & Confectionery, Biscuits & Cookies, Imported Snacks, Chips & Crisps, Beverages, Instant & Ready Food, Grocery Essentials, Breakfast Products, Dairy Products, Cosmetics & Beauty, Skin Care, Hair Care, Perfumes & Fragrances, Personal Care, Hygiene Products, Baby Care, Health & Wellness, Home & Cleaning, Kitchen Products, Home Appliances, Stationery & Office, Gifts & Lifestyle, Imported Products","subcategory":"","variant":"flavour/variant or empty","packageSize":"e.g. 57gm or 250ml or empty","unit":"pcs","description":"short honest detail from packet text only","tags":["seo","tags"],"isImported":true/false/null,"originEvidence":"exact packet words proving origin, or empty","suggestedPrice":number or null,"priceEvidence":"exact printed MRP text or empty","confidence":{"name":0-1,"brand":0-1,"category":0-1,"packageSize":0-1,"isImported":0-1,"suggestedPrice":0-1}}
Rules: name MUST include gm/ml when printed. isImported: false only if packet says Product of Bangladesh/Made in Bangladesh; true only if foreign country/currency/language evidence; else null. suggestedPrice ONLY if MRP/price clearly printed in BDT/Tk; foreign currency => null. Never invent discount, price, weight or origin. Uncertain text => lower confidence, empty field over guessing.`;

const parseImage = (dataUrl) => {
  const m = typeof dataUrl === "string"
    ? dataUrl.match(/^data:image\/(png|jpe?g|webp);base64,([A-Za-z0-9+/=\s]+)$/) : null;
  if (!m) return null;
  return { mime: m[1] === "jpg" ? "image/jpeg" : `image/${m[1]}`, base64: m[2].replace(/\s/g, "") };
};

export async function enhanceProductImage(dataUrl, fetchFn = fetch, strict = false) {
  const img = parseImage(dataUrl);
  if (!img) return { ok: false, status: 400, code: "BAD_IMAGE", message: "dataUrl must be a base64 png/jpg/webp image" };
  if (img.base64.length > 6_000_000) return { ok: false, status: 413, code: "TOO_LARGE", message: "Image too large" };
  const key = process.env.GEMINI_API_KEY;
  if (!key) return { ok: false, status: 503, code: "AI_NOT_CONFIGURED", message: "Gemini is not configured on the server — original photo can still be used" };
  const models = [...new Set([process.env.GEMINI_IMAGE_MODEL,
    "gemini-2.5-flash-image", "gemini-2.0-flash-preview-image-generation"].filter(Boolean))];
  let lastStatus = 502, lastMsg = "Gemini image edit failed — use the original photo";
  for (const model of models) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 90_000);
    try {
      const r = await fetchFn(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: "POST", signal: ctrl.signal,
        headers: { "Content-Type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify({
          contents: [{ parts: [{ text: strict ? STRICT_PROMPT : PROMPT }, { inlineData: { mimeType: img.mime, data: img.base64 } }] }],
          generationConfig: { responseModalities: ["TEXT", "IMAGE"] },
        }),
      });
      if (!r.ok) {
        lastStatus = r.status === 429 ? 429 : 502;
        lastMsg = r.status === 429
          ? "Gemini quota finished for now — use the original photo or try again later"
          : `Gemini image model unavailable (${model} HTTP ${r.status}) — use the original photo`;
        if (r.status === 429) break;
        continue;
      }
      const j = await r.json().catch(() => null);
      const parts = j?.candidates?.[0]?.content?.parts || [];
      const p = parts.find((x) => x?.inlineData?.data || x?.inline_data?.data);
      const data = p?.inlineData?.data || p?.inline_data?.data;
      const rawMime = p?.inlineData?.mimeType || p?.inline_data?.mime_type || "image/png";
      const outMime = ["image/png", "image/jpeg", "image/webp"].includes(rawMime) ? rawMime : "image/png";
      if (!data) { lastMsg = "Gemini returned no image — use the original photo"; continue; }
      return { ok: true, status: 200, model, dataUrl: `data:${outMime};base64,${data}` };
    } catch (e) {
      lastMsg = e?.name === "AbortError"
        ? "Gemini took too long — use the original photo or try again"
        : "Gemini image edit failed — use the original photo";
    } finally { clearTimeout(timer); }
  }
  return { ok: false, status: lastStatus, code: lastStatus === 429 ? "AI_QUOTA" : "AI_FAILED", message: lastMsg };
}

const num = (v) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : null; };
const conf = (v) => { const n = Number(v); return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0; };
export function parseProductDetails(text) {
  try {
    const j = JSON.parse(String(text).replace(/```json|```/g, "").trim());
    const d = {
      name: String(j.name || "").slice(0, 160), brand: String(j.brand || "").slice(0, 80),
      category: String(j.category || "").slice(0, 80), subcategory: String(j.subcategory || "").slice(0, 80),
      variant: String(j.variant || "").slice(0, 80), packageSize: String(j.packageSize || "").slice(0, 40),
      unit: String(j.unit || "pcs").slice(0, 20) || "pcs",
      description: String(j.description || "").slice(0, 600),
      tags: Array.isArray(j.tags) ? j.tags.map((x) => String(x).slice(0, 40)).filter(Boolean).slice(0, 12) : [],
      isImported: typeof j.isImported === "boolean" ? j.isImported : null,
      originEvidence: String(j.originEvidence || "").slice(0, 160),
      suggestedPrice: num(j.suggestedPrice), priceEvidence: String(j.priceEvidence || "").slice(0, 120),
      confidence: {}, uncertainFields: [],
    };
    for (const k of ["name", "brand", "category", "packageSize", "isImported", "suggestedPrice"])
      d.confidence[k] = conf(j.confidence?.[k]);
    if (d.suggestedPrice && !/(৳|\bTk\.?\b|\bBDT\b|\bTaka\b|টাকা)/i.test(d.priceEvidence)) d.suggestedPrice = null;
    if (d.suggestedPrice && d.suggestedPrice > 1_000_000) d.suggestedPrice = null;
    if (d.name && d.packageSize && !d.name.toLowerCase().includes(d.packageSize.toLowerCase()))
      d.name = `${d.name} ${d.packageSize}`.slice(0, 160);
    if (d.isImported !== null && !d.originEvidence) d.isImported = null;
    d.uncertainFields = Object.entries(d.confidence).filter(([, v]) => v < 0.7).map(([k]) => k);
    return d.name || d.brand ? d : null;
  } catch { return null; }
}

export async function extractProductDetails(dataUrl, fetchFn = fetch) {
  const img = parseImage(dataUrl);
  if (!img) return { ok: false, status: 400, code: "BAD_IMAGE", message: "bad image" };
  if (img.base64.length > 6_000_000) return { ok: false, status: 413, code: "TOO_LARGE", message: "Image too large" };
  const key = process.env.GEMINI_API_KEY;
  if (!key) return { ok: false, status: 503, code: "AI_NOT_CONFIGURED", message: "Gemini not configured — fill details manually" };
  const models = [...new Set([process.env.GEMINI_VISION_MODEL, process.env.GEMINI_MODEL,
    "gemini-2.5-flash", "gemini-2.0-flash"].filter(Boolean))];
  for (const model of models) {
    const ctrl = new AbortController(); const timer = setTimeout(() => ctrl.abort(), 60_000);
    try {
      const r = await fetchFn(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: "POST", signal: ctrl.signal,
        headers: { "Content-Type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify({ contents: [{ parts: [{ text: EXTRACT_PROMPT },
          { inlineData: { mimeType: img.mime, data: img.base64 } }] }],
          generationConfig: { responseMimeType: "application/json", temperature: 0 } }),
      });
      if (!r.ok) { if (r.status === 429) return { ok: false, status: 429, code: "AI_QUOTA", message: "Gemini quota — fill details manually" }; continue; }
      const j = await r.json().catch(() => null);
      const text = (j?.candidates?.[0]?.content?.parts || []).map((p) => p?.text || "").join("");
      const details = parseProductDetails(text);
      if (details) return { ok: true, status: 200, details };
    } catch { /* try next model */ } finally { clearTimeout(timer); }
  }
  return { ok: false, status: 502, code: "AI_FAILED", message: "Could not read packet — fill details manually" };
}

// HS256 JWT verify with node:crypto (same secret/claims as main server).
export function verifyStaffToken(token, secret) {
  if (!token || !secret) return { ok: false, status: 401, message: "Login required" };
  const parts = String(token).split(".");
  if (parts.length !== 3) return { ok: false, status: 401, message: "Invalid or expired token" };
  const [h, p, sig] = parts;
  const expected = crypto.createHmac("sha256", secret).update(`${h}.${p}`).digest("base64url");
  const a = Buffer.from(sig), b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b))
    return { ok: false, status: 401, message: "Invalid or expired token" };
  let payload;
  try {
    const header = JSON.parse(Buffer.from(h, "base64url").toString());
    if (header.alg !== "HS256") return { ok: false, status: 401, message: "Invalid or expired token" };
    payload = JSON.parse(Buffer.from(p, "base64url").toString());
  } catch { return { ok: false, status: 401, message: "Invalid or expired token" }; }
  if (payload.typ && payload.typ !== "access") return { ok: false, status: 401, message: "Invalid session" };
  if (!payload.exp || payload.exp * 1000 <= Date.now())
    return { ok: false, status: 401, message: "Invalid or expired token" };
  if (!["admin", "manager", "operator"].includes(payload.role))
    return { ok: false, status: 403, message: "Admin/manager/operator access required" };
  return { ok: true, payload };
}

export function createServer({ fetchFn = fetch } = {}) {
  const hits = new Map(); // ip -> [timestamps], 10/min like main server
  const rateLimited = (ip) => {
    const now = Date.now();
    const arr = (hits.get(ip) || []).filter((t) => now - t < 60_000);
    arr.push(now); hits.set(ip, arr);
    return arr.length > 10;
  };
  return http.createServer(async (req, res) => {
    const origins = (process.env.ALLOWED_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean);
    const origin = req.headers.origin || "";
    const cors = origins.includes(origin)
      ? { "Access-Control-Allow-Origin": origin, "Vary": "Origin",
          "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type,Authorization" } : {};
    const send = (status, body) => {
      res.writeHead(status, { "Content-Type": "application/json", ...cors });
      res.end(JSON.stringify(body));
    };
    const url = new URL(req.url || "/", "http://localhost");
    if (req.method === "OPTIONS") { res.writeHead(204, cors); return res.end(); }
    if (req.method === "GET" && url.pathname === "/") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", ...cors });
      return res.end(`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Firoza AI Camera</title><body style="font-family:system-ui;text-align:center;padding:48px 20px;background:#fff">
<h1>🤖 Firoza AI Camera</h1><p>Server live ✅ Nano Banana white-bg service.</p>
<p>Admin / Operator panel theke AI Camera use koro.</p></body>`);
    }
    if (req.method === "GET" && (url.pathname === "/api/health" || url.pathname === "/health"))
      return send(200, { ok: true, service: "firoza-ai-camera",
        geminiConfigured: !!process.env.GEMINI_API_KEY,
        jwtConfigured: !!process.env.JWT_SECRET });
    if (req.method !== "POST" || url.pathname !== "/api/admin/product-image/enhance")
      return send(404, { success: false, message: "Route not found" });
    if (!process.env.JWT_SECRET && (process.env.NODE_ENV === "production" || process.env.RENDER))
      return send(500, { success: false, message: "Server not configured" });
    const auth = req.headers.authorization || "";
    const v = verifyStaffToken(auth.startsWith("Bearer ") ? auth.slice(7) : "",
      process.env.JWT_SECRET || "dev-only-change-me");
    if (!v.ok) return send(v.status, { success: false, message: v.message });
    if (rateLimited(req.socket.remoteAddress || "?"))
      return send(429, { success: false, code: "RATE_LIMIT", message: "Too many AI requests — wait a minute" });
    let raw = "";
    for await (const chunk of req) {
      raw += chunk;
      if (raw.length > 9_000_000) return send(413, { success: false, code: "TOO_LARGE", message: "Image too large" });
    }
    let body; try { body = JSON.parse(raw || "{}"); }
    catch { return send(400, { success: false, message: "Bad JSON" }); }
    const [r, ex] = await Promise.all([
      enhanceProductImage(body?.dataUrl, fetchFn, body?.strict === true),
      extractProductDetails(body?.dataUrl, fetchFn).catch(() => null),
    ]);
    const details = ex?.ok ? ex.details : null;
    if (!r.ok) return send(r.status, { success: false, code: r.code, message: r.message, fallback: "original", details });
    return send(200, { success: true, dataUrl: r.dataUrl, model: r.model, provider: "gemini", details });
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT) || 10000;
  createServer().listen(port, () => console.log(`firoza-ai-camera listening on ${port}`));
}
