// King: reserved shop/staff names. A customer must never be able to sign
// up (or rename their profile) as the shop itself — "Verified Shop",
// "Firoza Super Shop", "Admin", "Operator", "Support", "Official" etc —
// so a review/order name can never impersonate the Verified Shop reply.
// Case, spacing, symbols, leetspeak, repeated letters, lookalike letters
// and common Bangla spellings are normalized before checking. Real
// personal names that merely contain the word Firoza (e.g. "Firoza
// Begum") stay allowed: only the bare shop name and shop/staff
// combinations are blocked. Existing accounts are never touched — the
// profile route only blocks a *change* to a reserved name.
// Keep in sync with client/src/lib/reserved-name.ts and
// admin/src/lib/reserved-name.ts (instant UI error; server decides).

export const RESERVED_NAME_MESSAGE =
  "এই নাম ব্যবহার হবে না, আসল নাম ব্যবহার করুন / This name cannot be used, please use your real name";

// Cyrillic/Greek lookalikes that render like Latin letters.
const LOOKALIKE: Record<string, string> = {
  "а": "a", "е": "e", "о": "o", "р": "p", "с": "c", "х": "x", "у": "y",
  "і": "i", "ј": "j", "ѕ": "s", "һ": "h", "ԁ": "d", "к": "k", "м": "m",
  "н": "h", "т": "t", "в": "b", "α": "a", "ο": "o", "ε": "e", "ι": "i",
  "κ": "k", "ν": "v", "ρ": "p", "τ": "t", "υ": "u", "χ": "x", "ß": "ss",
};
// Leetspeak used inside a word ("Adm1n", "5upport", "Fir0za").
const LEET: Record<string, string> = {
  "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t",
  "@": "a", "$": "s", "€": "e", "!": "i", "|": "i",
};

function normalizeToken(raw: string): string {
  // Trailing digits are decoration ("Admin123"), not leetspeak.
  const trimmed = raw.replace(/\d+$/, "").replace(/^[!|]+|[!|]+$/g, "");
  let out = "";
  for (const ch of trimmed.normalize("NFKD").toLowerCase()) {
    if (/[\u0300-\u036f]/.test(ch)) continue; // latin accents only
    out += LOOKALIKE[ch] ?? LEET[ch] ?? ch;
  }
  return out.replace(/[^a-z\u0980-\u09ff]/g, "");
}

const squeeze = (s: string) => s.replace(/(.)\1+/g, "$1");

/** Compact normalized form: "Firoza  Super-Shop!" -> "firozasupershop". */
export function normalizeReservedName(raw: unknown): string {
  return String(raw ?? "")
    .split(/[^\w\u00c0-\u024f\u0370-\u03ff\u0400-\u04ff\u0980-\u09ff@$€!|\u200c\u200d]+/)
    .map(normalizeToken)
    .join("");
}

function tokensOf(raw: unknown): string[] {
  return String(raw ?? "")
    .split(/[^\w\u00c0-\u024f\u0370-\u03ff\u0400-\u04ff\u0980-\u09ff@$€!|\u200c\u200d]+/)
    .map(normalizeToken)
    .filter(Boolean);
}

// Whole-name matches (compact form, symbols/spaces already removed).
const EXACT = new Set([
  // (normalized below)
  "firoza", "firoja", "phiroza", "firozah", "firozasupershop",
  "firozasuperstore", "firozashop", "firozastore", "firozamart",
  "supershop", "superstore", "verifiedshop", "verifiedstore",
  "officialshop", "officialstore", "shop", "store", "mart",
  "admin", "administrator", "superadmin", "operator", "support",
  "supportteam", "customersupport", "official", "moderator",
  "helpdesk", "staff", "manager", "management", "system", "owner",
  "team", "firozaofficial", "firozasupport", "firozaadmin",
  // Bangla spellings
  "ফিরোজা", "ফিরোজাসুপারশপ", "ফিরোজাশপ", "সুপারশপ", "যাচাইকৃতদোকান",
  "অ্যাডমিন", "এডমিন", "অপারেটর", "সাপোর্ট", "অফিসিয়াল", "দোকান",
  "কাস্টমারসাপোর্ট", "মালিক",
 ].map((w) => normalizeReservedName(w)));
const EXACT_SQUEEZED = new Set(Array.from(EXACT).map(squeeze));

// Any of these words anywhere in the name = impersonation, whatever the
// rest of the name is ("Admin Prince", "Prince Support", "Rahim Store").
const BLOCK_TOKENS = new Set([
  "admin", "administrator", "superadmin", "operator", "support",
  "official", "verified", "moderator", "helpdesk", "staff", "manager",
  "management", "system", "owner", "shop", "store", "mart", "supershop",
  "superstore", "অ্যাডমিন", "এডমিন", "অপারেটর", "সাপোর্ট", "অফিসিয়াল",
  "যাচাইকৃত", "দোকান", "শপ",
].map((w) => normalizeReservedName(w)));
const BLOCK_TOKENS_SQUEEZED = new Set(Array.from(BLOCK_TOKENS).map(squeeze));

// "Firoza" + one of these = the shop, not a person ("Firoza BD",
// "Team Firoza", "Super Firoza"). "Firoza Begum/Akter" has none: allowed.
const FIROZA_VARIANTS = ["firoza", "firoja", "phiroza", "firozah"];
const FIROZA_COMBO = new Set([
  "shop", "store", "mart", "super", "official", "verified", "support",
  "admin", "operator", "team", "bd", "bangladesh", "online", "officialbd",
]);

// Joined-up forms with no separator to tokenize ("FirozaSuperShop123").
const CONTAINS = [
  "firozasupershop", "firozashop", "firozastore", "firozamart",
  "verifiedshop", "officialshop", "ফিরোজাসুপারশপ", "ফিরোজাশপ",
  "যাচাইকৃতদোকান",
].map((w) => normalizeReservedName(w));

export function isReservedName(raw: unknown): boolean {
  const compact = normalizeReservedName(raw);
  if (!compact) return false;
  const squeezed = squeeze(compact);
  if (EXACT.has(compact) || EXACT_SQUEEZED.has(squeezed)) return true;
  if (CONTAINS.some((c) => compact.includes(c) || squeezed.includes(squeeze(c))))
    return true;

  // Joined forms: AdminBD / SupportBD / VerifiedShopBD. Narrow (King
  // 2026-12-24): ordinary names must not be falsely blocked — "Admina
  // Khatun" is a real name, so only a shop-style suffix/prefix counts.
  const JOIN_SUFFIX = ["bd", "bangladesh", "official", "team", "shop", "store", "support", "admin", "online"];
  for (const t of ["admin", "operator", "support", "verified", "official", "moderator", "helpdesk"]) {
    if (squeezed.startsWith(t) && JOIN_SUFFIX.includes(squeezed.slice(t.length))) return true;
    if (squeezed.endsWith(t) && JOIN_SUFFIX.includes(squeezed.slice(0, -t.length))) return true;
  }
  for (const v of FIROZA_VARIANTS)
    if (squeezed.startsWith(v) && squeezed.length > v.length &&
        [...FIROZA_COMBO].some((c) => squeezed.slice(v.length).startsWith(c))) return true;
    else if (squeezed.endsWith(v) && squeezed.length > v.length &&
        [...FIROZA_COMBO].some((c) => squeezed.slice(0, -v.length).endsWith(c))) return true;
  const tokens = tokensOf(raw);
  for (const t of tokens)
    if (BLOCK_TOKENS.has(t) || BLOCK_TOKENS_SQUEEZED.has(squeeze(t))) return true;

  const hasFiroza = tokens.some((t) => FIROZA_VARIANTS.includes(squeeze(t)));
  if (hasFiroza && tokens.some((t) => FIROZA_COMBO.has(squeeze(t)))) return true;
  // Bangla: ফিরোজা + shop/team/super words (দোকান/শপ already token-blocked).
  if (compact.includes(normalizeReservedName("ফিরোজা")) &&
      ["সুপার", "টিম", "অনলাইন", "বিডি", "বাংলাদেশ"]
        .some((w) => compact.includes(normalizeReservedName(w))))
    return true;
  return false;
}
