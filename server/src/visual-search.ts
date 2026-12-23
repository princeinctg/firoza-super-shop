// Daraz-style visual product search (King).
// Gemini vision identifies the product in the photo (type/brand/colors/
// keywords); matching itself is deterministic scoring against the real
// product DB metadata — never random products. Without GEMINI_API_KEY we
// fall back to the client-computed dominant colors only and say so.
export interface VisualAnalysis {
  productType: string; brand: string; categoryGuess: string;
  colors: string[]; keywords: string[]; source: "gemini" | "local-colors"; aiError?: string;
}
const clean = (v: any, max = 80) => String(v || "").trim().slice(0, max);
const cleanList = (v: any, max = 12) => (Array.isArray(v) ? v : [])
  .map((x) => clean(x, 40).toLowerCase()).filter(Boolean).slice(0, max);

export async function analyzeImage(mime: string, base64: string, localColors: string[]): Promise<VisualAnalysis> {
  const fallback: VisualAnalysis = { productType: "", brand: "", categoryGuess: "",
    colors: cleanList(localColors, 6), keywords: [], source: "local-colors" };
  if (!process.env.GEMINI_API_KEY) return fallback;
  const models = [...new Set([process.env.GEMINI_VISION_MODEL, process.env.GEMINI_MODEL,
    "gemini-3.5-flash-lite", "gemini-flash-lite-latest", "gemini-3.1-flash-lite", "gemini-flash-latest"].filter(Boolean))] as string[];
  const prompt = `Identify the single main retail product in this photo for a Bangladeshi super shop search.
Reply ONLY with JSON: {"productType":"short english type e.g. face wash","brand":"visible brand or empty","categoryGuess":"one of: chocolate, skin care, cosmetics, grocery, baby care, household, snacks, drinks, personal care, other","colors":["main packaging colors"],"keywords":["english search words incl. visible label words, flavour, size if readable"]}`;
  const deadline = Date.now() + 30_000;
  for (const model of models) {
  if (Date.now() > deadline) break;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), Math.max(1000, Math.min(15_000, deadline - Date.now())));
  try {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: "POST", signal: ctrl.signal,
      headers: { "Content-Type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY! },
      body: JSON.stringify({ contents: [{ parts: [
        { text: prompt }, { inlineData: { mimeType: mime, data: base64 } }] }],
        generationConfig: { temperature: 0, maxOutputTokens: 1000, responseMimeType: "application/json" } }),
    });
    if (!r.ok) { const body = (await r.text().catch(() => "")).slice(0, 300);
      console.error("visual-search gemini", model, r.status, body);
      let msg = ""; try { msg = JSON.parse(body)?.error?.message || ""; } catch {}
      fallback.aiError = `${model} HTTP ${r.status} ${String(msg).slice(0, 120)}`; if (r.status === 429) break; continue; }
    const j: any = await r.json().catch(() => null);
    const text = j?.candidates?.[0]?.content?.parts?.map((p: any) => p.text || "").join("") || "";
    const parsed = JSON.parse(text.replace(/```json|```/g, "").trim());
    return { productType: clean(parsed.productType).toLowerCase(), brand: clean(parsed.brand).toLowerCase(),
      categoryGuess: clean(parsed.categoryGuess).toLowerCase(),
      colors: [...new Set([...cleanList(parsed.colors, 6), ...fallback.colors])].slice(0, 8),
      keywords: cleanList(parsed.keywords), source: "gemini" };
  } catch (e: any) { console.error("visual-search gemini error", model, e?.message);
    fallback.aiError = `${model} ${String(e?.message || "error").slice(0, 80)}`; }
  finally { clearTimeout(timer); }
  }
  return fallback;
}

const tokens = (s: string) => s.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2);
export function scoreProduct(p: any, a: VisualAnalysis): number {
  const name = String(p.name || "").toLowerCase();
  const brand = String(p.brand?.name || "").toLowerCase();
  const category = `${p.category?.name || ""} ${p.category?.slug || ""}`.toLowerCase().replace(/-/g, " ");
  const meta = `${name} ${brand} ${category} ${(p.tags || []).join(" ")} ${p.description || ""} ${p.packageSize || ""}`.toLowerCase();
  let score = 0;
  if (a.brand && brand && (brand.includes(a.brand) || a.brand.includes(brand))) score += 40;
  for (const w of tokens(a.productType)) if (name.includes(w)) score += 18; else if (meta.includes(w)) score += 8;
  for (const k of a.keywords) for (const w of tokens(k)) {
    if (name.includes(w)) score += 10; else if (brand.includes(w)) score += 12; else if (meta.includes(w)) score += 4;
  }
  if (a.categoryGuess && category) {
    const guess = a.categoryGuess.replace(/[^a-z ]/g, "");
    if (guess && (category.includes(guess) || guess.split(" ").some((w) => w.length > 3 && category.includes(w)))) score += 15;
  }
  for (const c of a.colors) if (meta.includes(c)) score += 3;
  if (p.images?.length) score += 2;
  return score;
}
export function rankProducts(products: any[], a: VisualAnalysis) {
  const scored = products.map((p) => ({ p, score: scoreProduct(p, a) }))
    .filter((x) => x.score >= 12).sort((x, y) => y.score - x.score || (y.p.soldCount || 0) - (x.p.soldCount || 0));
  const top = scored[0]?.score || 0;
  return scored.slice(0, 24).map((x) => ({ ...x, similarity: top ? Math.min(99, Math.round((x.score / top) * 100)) : 0 }));
}
