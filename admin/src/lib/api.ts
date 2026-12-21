export const API = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";
export const taka = (n: number) => "৳" + Number(n || 0).toLocaleString("en-IN");
// King rule: English = ALL English, Bangla = ALL Bangla (default).
// LANG_KEY in lib/i18n.tsx is "firoza-lang".
export function currentLang(): "bn" | "en" {
  try { return localStorage.getItem("firoza-lang") === "en" ? "en" : "bn"; } catch { return "bn"; }
}
export const pick = (bn: string, en: string) => (currentLang() === "en" ? en : bn);
// Server errors arrive bilingual "বাংলা / English" — show only the chosen side.
export function pickServerMessage(msg: string): string {
  const i = msg.indexOf(" / ");
  if (i < 0) return msg;
  const bn = msg.slice(0, i), en = msg.slice(i + 3);
  if (!/[\u0980-\u09FF]/.test(bn) || !en) return msg;
  return currentLang() === "en" ? en : bn;
}
export async function api(path: string, opts: RequestInit = {}) {
  const t = typeof window !== "undefined" ? localStorage.getItem("firoza-admin-token") : null;
  const r = await fetch(API + path, { cache: "no-store", ...opts, headers: { "Content-Type": "application/json", ...(t ? { Authorization: `Bearer ${t}` } : {}), ...(opts.headers || {}) } });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(pickServerMessage(data.message || pick("অনুরোধ ব্যর্থ হয়েছে", "Request failed")));
  return data;
}
