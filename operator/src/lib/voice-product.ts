// King 2026-12-29: Admin/Operator Bangla voice product + price.
// Pure parser (unit-testable, no mic): "KitKat 40 gram 60 taka stock 20"
// -> name/packageSize/price/stock. Component shows a confirm preview;
// this module never saves anything.
import { rankVoiceMatches, VOICE_ACCEPT_CONFIDENCE } from "./voice-fuzzy";
export type VoiceProductResult = {
  transcript: string;
  name: string;
  price: number | null;
  discountPrice: number | null;
  stock: number | null;
  packageSize: string;
  unit: string;
  category: any | null;
  brand: any | null;
  matched: any | null;
  matchedScore: number;
  confidence: number;
  alternatives: any[];
  ambiguous: boolean;
  warnings: string[];
};

const BN: Record<string, string> = { "০": "0", "১": "1", "২": "2", "৩": "3", "৪": "4", "৫": "5", "৬": "6", "৭": "7", "৮": "8", "৯": "9" };
const NUMWORDS: Record<string, number> = {
  ek: 1, one: 1, "এক": 1, dui: 2, two: 2, "দুই": 2, tin: 3, three: 3, "তিন": 3,
  char: 4, four: 4, "চার": 4, pach: 5, panch: 5, five: 5, "পাঁচ": 5,
  choy: 6, six: 6, "ছয়": 6, sat: 7, seven: 7, "সাত": 7, at: 8, eight: 8, "আট": 8,
  noy: 9, nine: 9, "নয়": 9, dosh: 10, ten: 10, "দশ": 10,
  egaro: 11, "এগারো": 11, baro: 12, "বারো": 12, tero: 13, "তেরো": 13,
  chouddo: 14, "চৌদ্দ": 14, ponero: 15, "পনেরো": 15, sholo: 16, "ষোলো": 16,
  sotero: 17, "সতেরো": 17, atharo: 18, "আঠারো": 18, unish: 19, "ঊনিশ": 19,
  bish: 20, kuri: 20, twenty: 20, "বিশ": 20, "কুড়ি": 20,
  trish: 30, thirty: 30, "ত্রিশ": 30, challish: 40, forty: 40, "চল্লিশ": 40,
  panchash: 50, fifty: 50, "পঞ্চাশ": 50, shat: 60, sixty: 60, "ষাট": 60,
  sottor: 70, seventy: 70, "সত্তর": 70, ashi: 80, eighty: 80, "আশি": 80,
  nobboi: 90, ninety: 90, "নব্বই": 90, eksho: 100, hundred: 100, "একশো": 100, "একশ": 100,
  ordhek: 0.5, half: 0.5, "অর্ধেক": 0.5, adha: 0.5, "আধা": 0.5, der: 1.5, "দেড়": 1.5,
};
const SYN: Record<string, string> = {
  "ডিম": "egg", dim: "egg", "চাল": "rice", chal: "rice", "তেল": "oil", tel: "oil",
  "চিনি": "sugar", chini: "sugar", "লবণ": "salt", lobon: "salt", "আটা": "flour", ata: "flour",
  "দুধ": "milk", dudh: "milk", "চা": "tea", cha: "tea", "বিস্কুট": "biscuit", biscut: "biscuit",
  "চকলেট": "chocolate", "সাবান": "soap", saban: "soap", "শ্যাম্পু": "shampoo",
  "ডাল": "lentil", dal: "lentil", "কফি": "coffee", "জুস": "juice", "পানি": "water", pani: "water",
  "নুডলস": "noodles", "চিপস": "chips", "কেক": "cake",
};
const SIZE_UNITS: Record<string, string> = {
  gram: "gm", grams: "gm", gm: "gm", g: "gm", "গ্রাম": "gm",
  kg: "kg", kilo: "kg", "কেজি": "kg", ml: "ml", "মিলি": "ml",
  litre: "litre", liter: "litre", l: "litre", "লিটার": "litre",
};
const PRICE_WORDS = new Set(["taka", "টাকা", "tk", "৳"]);
const STOP = new Set(["ar", "and", "ebong", "এবং", "আর", "dao", "দাও", "den", "দিন", "koro", "করো", "korun", "করুন",
  "add", "যোগ", "price", "dam", "দাম", "rate", "product", "পণ্য", "new", "notun", "নতুন", "please", "the", "a", "an"]);

export function normalizeVoiceProductText(text: string): string {
  return String(text || "")
    .replace(/[০-৯]/g, (d) => BN[d] || d)
    .replace(/৳/g, " taka ")
    .toLowerCase()
    .replace(/[.,!?;:।]/g, " ")
    .replace(/(\d)\s*(gram|grams|gm|kg|ml|litre|liter|taka|tk)\b/g, "$1 $2")
    .replace(/\s+/g, " ")
    .trim();
}
const tokensOf = (t: string) => normalizeVoiceProductText(t).split(" ").filter(Boolean);
const numOf = (tok: string): number | null =>
  /^\d+(\.\d+)?$/.test(tok) ? Number(tok) : tok in NUMWORDS ? NUMWORDS[tok] : null;
const wordsOf = (v: any) => tokensOf(String(v || "")).filter((w) => w.length > 1);

function findNamed(list: any[], tokens: string[]): { item: any; used: string[] } | null {
  let best: any = null;
  for (const item of list || []) {
    const nameWords = wordsOf(item?.name);
    if (!nameWords.length) continue;
    const hit = nameWords.filter((w) => tokens.includes(w) || tokens.includes(SYN[w] || ""));
    if (hit.length === nameWords.length && (!best || nameWords.length > best.used.length))
      best = { item, used: nameWords };
  }
  return best;
}

function matchProduct(nameWords: string[], products: any[]) {
  const rank = rankVoiceMatches(nameWords, products || [], SYN);
  const best = rank.best;
  return {
    p: best && best.confidence >= VOICE_ACCEPT_CONFIDENCE ? best.product : null,
    score: best ? best.confidence * 3 : 0,
    confidence: best?.confidence ?? 0,
    alternatives: rank.alternatives.map((a) => a.product),
    ambiguous: rank.ambiguous,
  };
}

export function parseVoiceProduct(
  transcript: string,
  opts: { products?: any[]; categories?: any[]; brands?: any[] } = {},
): VoiceProductResult {
  const tokens = tokensOf(transcript);
  const used = new Array(tokens.length).fill(false);
  let price: number | null = null, discountPrice: number | null = null;
  let stock: number | null = null, packageSize = "", unit = "";

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    const nextNum = i + 1 < tokens.length ? numOf(tokens[i + 1]) : null;
    const prevNum = i > 0 ? numOf(tokens[i - 1]) : null;
    // stock 20 / mojud 20
    if ((tok === "stock" || tok === "mojud" || tok === "মজুদ" || tok === "স্টক" || tok === "quantity") && nextNum !== null) {
      stock = Math.round(nextNum); used[i] = used[i + 1] = true; i++; continue;
    }
    // discount 50 taka
    if ((tok === "discount" || tok === "offer" || tok === "অফার") && nextNum !== null) {
      discountPrice = nextNum; used[i] = used[i + 1] = true;
      if (PRICE_WORDS.has(tokens[i + 2] || "")) used[i + 2] = true;
      i++; continue;
    }
    // price/dam 60
    if ((tok === "price" || tok === "dam" || tok === "দাম" || tok === "rate") && nextNum !== null) {
      price = nextNum; used[i] = used[i + 1] = true;
      if (PRICE_WORDS.has(tokens[i + 2] || "")) used[i + 2] = true;
      i++; continue;
    }
    // 60 taka
    if (PRICE_WORDS.has(tok) && prevNum !== null && !used[i - 1]) {
      if (price === null) price = prevNum;
      used[i] = used[i - 1] = true; continue;
    }
    // 40 gram / 500 ml / 1 kg
    if (SIZE_UNITS[tok] && prevNum !== null && !used[i - 1]) {
      packageSize = `${prevNum}${SIZE_UNITS[tok]}`;
      unit = SIZE_UNITS[tok] === "gm" || SIZE_UNITS[tok] === "kg" ? "pcs" : SIZE_UNITS[tok];
      used[i] = used[i - 1] = true; continue;
    }
  }
  // Bare trailing number with a price word anywhere missing: last unused
  // number becomes price only if name words exist before it ("dim 12").
  if (price === null) {
    for (let i = tokens.length - 1; i >= 1; i--) {
      const n = numOf(tokens[i]);
      if (n !== null && !used[i]) { price = n; used[i] = true; break; }
    }
  }

  const rest = tokens.filter((_, i) => !used[i] && !STOP.has(tokens[i]));
  const catHit = findNamed(opts.categories || [], rest);
  const brandHit = findNamed(opts.brands || [], rest);
  // Category words leave the name; brand words stay (packet name includes brand).
  const nameWords = rest.filter((w) => !(catHit && catHit.used.includes(w)));
  const { p: matched, score, confidence, alternatives, ambiguous } = matchProduct(nameWords, opts.products || []);
  // eslint-disable-next-line no-control-regex -- intentional non-ASCII check
  const spokenName = nameWords.map((w) => (SYN[w] && /[^\x00-\x7F]/.test(w) ? SYN[w] : w)).join(" ");
  const name = matched?.name || spokenName.replace(/\b\w/g, (c) => c.toUpperCase());

  const warnings: string[] = [];
  if (!name) warnings.push("name");
  if (price === null) warnings.push("price");
  if (discountPrice !== null && price !== null && discountPrice >= price) warnings.push("discount");
  return {
    transcript, name, price, discountPrice, stock, packageSize, unit,
    category: catHit?.item || matched?.category || null,
    brand: brandHit?.item || matched?.brand || null,
    matched, matchedScore: score, confidence, alternatives, ambiguous, warnings,
  };
}
