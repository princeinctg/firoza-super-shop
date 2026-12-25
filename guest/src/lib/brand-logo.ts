// King: brand auto logo — every brand always shows a logo, never blank text.
// Order: 1) logo saved on the brand (admin/API, incl. Mongo /api/images),
// 2) built-in official logo file for known brands, 3) auto-generated
// monogram badge from the brand name (new brand = logo instantly, no code).
const KNOWN: Record<string, string> = {
  "aci": "/brands/aci.svg?v=3",
  "aarong-dairy": "/brands/aarong-dairy.svg?v=3",
  "amul": "/brands/amul.svg?v=3",
  "bakeman-s": "/brands/bakeman-s.svg?v=3",
  "bisk-club": "/brands/bisk-club.svg?v=3",
  "bombay-sweets": "/brands/bombay-sweets.svg?v=3",
  "bounty": "/brands/bounty.svg?v=3",
  "brylcreem": "/brands/brylcreem.svg?v=3",
  "cadbury": "/brands/cadbury.svg?v=3",
  "center-fresh": "/brands/center-fresh.svg?v=3",
  "cerave": "/brands/cerave.svg?v=3",
  "chupa-chups": "/brands/chupa-chups.svg?v=3",
  "cocola": "/brands/cocola.svg?v=3",
  "colgate": "/brands/colgate.svg?v=3",
  "cosco": "/brands/cosco.svg?v=3",
  "dabur": "/brands/dabur.svg?v=3",
  "dan-cake": "/brands/dan-cake.svg?v=3",
  "dettol": "/brands/dettol.svg?v=3",
  "euro-fresh": "/brands/euro-fresh.svg?v=3",
  "faymas": "/brands/faymas.svg?v=3",
  "ferrero": "/brands/ferrero.svg?v=3",
  "floris": "/brands/floris.svg?v=3",
  "foster-clark-s": "/brands/foster-clark-s.svg?v=3",
  "funtastic": "/brands/funtastic.svg?v=3",
  "gandour": "/brands/gandour.svg?v=3",
  "gatsby": "/brands/gatsby.svg?v=3",
  "goldmark": "/brands/goldmark.svg?v=3",
  "hit": "/brands/hit.svg?v=3",
  "happy-bite": "/brands/happy-bite.svg?v=3",
  "haque": "/brands/haque.svg?v=3",
  "hi5": "/brands/hi5.svg?v=3",
  "johnson-s": "/brands/johnson-s.svg?v=3",
  "kinder": "/brands/kinder.svg?v=3",
  "kishwan": "/brands/kishwan.svg?v=3",
  "kitkat": "/brands/kitkat.svg?v=3",
  "kodomo": "/brands/kodomo.svg?v=3",
  "koh-kae": "/brands/koh-kae.svg?v=3",
  "kool": "/brands/kool.svg?v=3",
  "l-or-al": "/brands/loreal.svg?v=3",
  "life": "/brands/life.svg?v=3",
  "life-care": "/brands/life-care.svg?v=3",
  "lifebuoy": "/brands/lifebuoy.svg?v=3",
  "like": "/brands/like.svg?v=3",
  "lindt": "/brands/lindt.svg?v=3",
  "mama": "/brands/mama.svg?v=3",
  "marks": "/brands/marks.svg?v=3",
  "maybelline": "/brands/maybelline.svg?v=3",
  "mediplus": "/brands/mediplus.svg?v=3",
  "memory": "/brands/memory.svg?v=3",
  "mentos": "/brands/mentos.svg?v=3",
  "meril": "/brands/meril.svg?v=3",
  "millat": "/brands/millat.svg?v=3",
  "mithai": "/brands/mithai.svg?v=3",
  "mortein": "/brands/mortein.svg?v=3",
  "mr-noodles": "/brands/mr-noodles.svg?v=3",
  "nandini": "/brands/nandini.svg?v=3",
  "neocare": "/brands/neocare.svg?v=3",
  "nestl": "/brands/nestle.svg?v=3",
  "nivea": "/brands/nivea.svg?v=3",
  "nur": "/brands/nur.svg?v=3",
  "nutrilife": "/brands/nutrilife.svg?v=3",
  "olympic": "/brands/olympic.svg?v=3",
  "paragon-dairy": "/brands/paragon-dairy.svg?v=3",
  "pran": "/brands/pran.svg?v=3",
  "radhuni": "/brands/radhuni.svg?v=3",
  "ruchi": "/brands/ruchi.svg?v=3",
  "sakura": "/brands/sakura.svg?v=3",
  "samyang": "/brands/samyang.svg?v=3",
  "shezan": "/brands/shezan.svg?v=3",
  "signal": "/brands/signal.svg?v=3",
  "smartcare": "/brands/smartcare.svg?v=3",
  "snickers": "/brands/snickers.svg?v=3",
  "square": "/brands/square.svg?v=3",
  "the-belgian": "/brands/the-belgian.svg?v=3",
  "unilever": "/brands/unilever.svg?v=3",
  "vatika": "/brands/vatika.svg?v=3",
  "whiteplus": "/brands/whiteplus.svg?v=3",
  "wild-stone": "/brands/wild-stone.svg?v=3",
  "yummy": "/brands/yummy.svg?v=3",
  "l-oreal": "/brands/loreal.svg?v=3", loreal: "/brands/loreal.svg?v=3", nestle: "/brands/nestle.svg?v=3",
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
