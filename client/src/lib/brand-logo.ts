// King: brand auto logo — every brand always shows a logo, never blank text.
// Order: 1) logo saved on the brand (admin/API, incl. Mongo /api/images),
// 2) built-in official logo file for known brands, 3) auto-generated
// monogram badge from the brand name (new brand = logo instantly, no code).
const KNOWN: Record<string, string> = {
  aci: "/brands/aci.svg?v=2", olympic: "/brands/olympic.svg?v=2",
  cadbury: "/brands/cadbury.svg?v=2", cerave: "/brands/cerave.svg?v=2", ferrero: "/brands/ferrero.svg?v=2",
  kitkat: "/brands/kitkat.svg?v=2", "l-oreal": "/brands/loreal.svg?v=2", loreal: "/brands/loreal.svg?v=2", "l-or-al": "/brands/loreal.svg?v=2",
  lindt: "/brands/lindt.svg?v=2", maybelline: "/brands/maybelline.svg?v=2", nestle: "/brands/nestle.svg?v=2", nestl: "/brands/nestle.svg?v=2",
  nivea: "/brands/nivea.svg?v=2", pran: "/brands/pran.svg?v=2", square: "/brands/square.svg?v=2", unilever: "/brands/unilever.svg?v=2",
  "bombay-sweets": "/brands/bombay-sweets.svg?v=2",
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

// King: if a logo file/upload fails to load, show the auto badge
// instead of a broken/blank picture.
export function brandMonogram(name?: string): string { return monogram(name || "?"); }
