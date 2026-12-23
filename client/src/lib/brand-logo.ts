// King: brand auto logo — every brand always shows a logo, never blank text.
// Order: 1) logo saved on the brand (admin/API, incl. Mongo /api/images),
// 2) built-in official logo file for known brands, 3) auto-generated
// monogram badge from the brand name (new brand = logo instantly, no code).
const KNOWN: Record<string, string> = {
  aci: "/brands/aci.svg", olympic: "/brands/olympic.svg",
  cadbury: "/brands/cadbury.svg", cerave: "/brands/cerave.svg", ferrero: "/brands/ferrero.svg",
  kitkat: "/brands/kitkat.svg", "l-oreal": "/brands/loreal.svg", loreal: "/brands/loreal.svg", "l-or-al": "/brands/loreal.svg",
  lindt: "/brands/lindt.svg", maybelline: "/brands/maybelline.svg", nestle: "/brands/nestle.svg", nestl: "/brands/nestle.svg",
  nivea: "/brands/nivea.svg", pran: "/brands/pran.svg", square: "/brands/square.svg", unilever: "/brands/unilever.svg",
  "bombay-sweets": "/brands/bombay-sweets.svg",
};
const PALETTES: [string, string][] = [
  ["#7c3aed", "#db2777"], ["#059669", "#0ea5e9"], ["#ea580c", "#dc2626"],
  ["#2563eb", "#7c3aed"], ["#db2777", "#f59e0b"], ["#0891b2", "#059669"],
];
function monogram(name: string): string {
  const clean = (name || "?").trim();
  const initials = clean.split(/\s+/).slice(0, 2).map(w => w[0]).join("").toUpperCase() || "?";
  let h = 0; for (const c of clean.toLowerCase()) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const [a, b] = PALETTES[h % PALETTES.length];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="320" viewBox="0 0 320 320"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect x="60" y="60" width="200" height="200" rx="48" fill="url(#g)"/><text x="160" y="160" font-family="Arial,sans-serif" font-size="${initials.length > 1 ? 96 : 120}" font-weight="900" fill="#fff" text-anchor="middle" dominant-baseline="central">${initials}</text></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}
export function brandLogoSrc(b: { name?: string; slug?: string; logo?: string }): string {
  if (b?.logo && /^(https?:\/\/|\/)/.test(b.logo)) return b.logo;
  const slug = (b?.slug || "").toLowerCase();
  if (KNOWN[slug]) return KNOWN[slug];
  const byName = (b?.name || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  if (KNOWN[byName]) return KNOWN[byName];
  return monogram(b?.name || slug || "?");
}
