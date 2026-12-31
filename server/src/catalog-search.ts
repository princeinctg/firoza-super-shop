// Typed-search synonym expansion + relevance ranking (audit bugs 6).
//
// Voice search already understood Bangla/Roman words ("dim"/"ডিম" -> egg)
// through the client voice-fuzzy BANGLA_BRAIN, but typed search was a plain
// substring match, so typing dim/ডিম found 0 products while egg found them,
// and "chocolate" ranked by rating/age so a chocolate-flavoured Complan or
// chocolate cookies could sit above actual chocolate. This module is the
// server-side equivalent for typed search: every typed surface that goes
// through the API (customer search page, shop search, suggest dropdown,
// admin/operator product search) expands the same synonyms and ranks by
// relevance first.

// Bangla script + Roman Bangla + common mis-spellings -> catalogue word.
// Mirrors client/src/lib/voice-fuzzy.ts BANGLA_BRAIN (copied: no shared
// package between panels and server).
export const SEARCH_SYNONYMS: Record<string, string> = {
  "ডিম": "egg", dim: "egg", deem: "egg", dheem: "egg", anda: "egg", "আন্ডা": "egg", eggs: "egg",
  "চাল": "rice", chal: "rice", chaul: "rice", caul: "rice", "ভাত": "rice", bhat: "rice",
  "তেল": "oil", tel: "oil", tail: "oil", "সয়াবিন": "soyabean", soyabin: "soyabean",
  "লবণ": "salt", lobon: "salt", labon: "salt", "নুন": "salt", nun: "salt",
  "চিনি": "sugar", chini: "sugar", ceeni: "sugar", "গুড়": "jaggery", gur: "jaggery",
  "আটা": "flour", ata: "flour", "ময়দা": "flour", moyda: "flour", maida: "flour", "সুজি": "semolina", suji: "semolina",
  "দুধ": "milk", dudh: "milk", doodh: "milk", "দই": "yogurt", doi: "yogurt", "মাখন": "butter", makhon: "butter",
  "পনির": "cheese", ponir: "cheese", "ঘি": "ghee", "মধু": "honey", modhu: "honey",
  "চা": "tea", cha: "tea", caa: "tea", "কফি": "coffee", kofi: "coffee",
  "বিস্কুট": "biscuit", biscut: "biscuit", biskit: "biscuit", biskut: "biscuit", biscuits: "biscuit",
  "চকলেট": "chocolate", choklet: "chocolate", choklate: "chocolate", coklet: "chocolate", chocolates: "chocolate",
  "কুকি": "cookie", cookies: "cookie",
  "সাবান": "soap", saban: "soap", shaban: "soap", sabun: "soap",
  "শ্যাম্পু": "shampoo", shampu: "shampoo", sampu: "shampoo",
  "মুরগি": "chicken", murgi: "chicken", "মাছ": "fish", mach: "fish", maach: "fish",
  "আলু": "potato", alu: "potato", aalu: "potato",
  "পেঁয়াজ": "onion", peyaj: "onion", piaj: "onion", peaj: "onion",
  "রসুন": "garlic", roshun: "garlic", rosun: "garlic",
  "মরিচ": "chilli", morich: "chilli", moric: "chilli",
  "হলুদ": "turmeric", holud: "turmeric", "আদা": "ginger", ada: "ginger",
  "জিরা": "cumin", jira: "cumin", "ধনিয়া": "coriander", dhonia: "coriander",
  "এলাচ": "cardamom", elach: "cardamom", "দারচিনি": "cinnamon", darchini: "cinnamon",
  "লবঙ্গ": "clove", lobongo: "clove", "তেজপাতা": "bay", tejpata: "bay",
  "সরিষা": "mustard", sorisha: "mustard", shorisha: "mustard",
  "বাদাম": "nut", badam: "nut", "কাজু": "cashew", kaju: "cashew", "কিসমিস": "raisin", kismis: "raisin",
  "খেজুর": "date", khejur: "date", "আম": "mango", aam: "mango", "কলা": "banana", kola: "banana",
  "আপেল": "apple", apel: "apple", "কমলা": "orange", komola: "orange", "লেবু": "lemon", lebu: "lemon",
  "আনারস": "pineapple", anaros: "pineapple", "তরমুজ": "watermelon", tormuj: "watermelon", "পেঁপে": "papaya", pepe: "papaya",
  "বেগুন": "brinjal", begun: "brinjal", "কুমড়া": "pumpkin", kumra: "pumpkin", "লাউ": "gourd", lau: "gourd",
  "করলা": "bitter", korola: "bitter", "ফুলকপি": "cauliflower", fulkopi: "cauliflower",
  "বাঁধাকপি": "cabbage", badhakopi: "cabbage", "গাজর": "carrot", gajor: "carrot",
  "শসা": "cucumber", shosha: "cucumber", "টমেটো": "tomato",
  "মাংস": "meat", mangsho: "meat", mangso: "meat", "গরু": "beef", goru: "beef",
  "খাসি": "mutton", khashi: "mutton", khasi: "mutton",
  "চিংড়ি": "shrimp", chingri: "shrimp", "ইলিশ": "hilsa", ilish: "hilsa",
  "ডাল": "lentil", dal: "lentil", daal: "lentil", "ছোলা": "chickpea", chola: "chickpea", "মটর": "peas", motor: "peas",
  "মুড়ি": "muri", "চিড়া": "chira", "চানাচুর": "chanachur",
  "নুডলস": "noodles", nuduls: "noodles", nodules: "noodles", "পাস্তা": "pasta",
  "জুস": "juice", jus: "juice", "পানি": "water", pani: "water", paani: "water",
  "কেক": "cake", kek: "cake", "চিপস": "chips", cips: "chips",
  "টুথপেস্ট": "toothpaste", tothpest: "toothpaste", "ক্রিম": "cream",
  "লোশন": "lotion", "পারফিউম": "perfume", "ডায়াপার": "diaper", "টিস্যু": "tissue",
  "কিটক্যাট": "kitkat", kitket: "kitkat", kitkate: "kitkat",
  "কুরকুরে": "kurkure", kurkuri: "kurkure", korkore: "kurkure",
};

// Two-word Bangla phrases -> catalogue words (checked before single words).
const SEARCH_PHRASES: Record<string, string[]> = {
  "sorishar tel": ["mustard", "oil"], "সরিষার তেল": ["mustard", "oil"], "shorishar tel": ["mustard", "oil"],
  "chuler tel": ["hair", "oil"], "চুলের তেল": ["hair", "oil"],
  "narkel tel": ["coconut", "oil"], "নারকেল তেল": ["coconut", "oil"],
  "gorur mangsho": ["beef"], "গরুর মাংস": ["beef"],
  "khashir mangsho": ["mutton"], "খাসির মাংস": ["mutton"],
  "kacha morich": ["green", "chilli"], "কাঁচা মরিচ": ["green", "chilli"],
  "gol morich": ["black", "pepper"], "গোল মরিচ": ["black", "pepper"],
  "sukna morich": ["dry", "chilli"], "শুকনা মরিচ": ["dry", "chilli"],
};

export type ExpandedToken = { token: string; viaSynonym: boolean };

const tokenize = (v: any): string[] =>
  String(v || "").toLowerCase().replace(/[.,!?;:।()[\]{}"'`]/g, " ").split(/\s+/).filter(Boolean);

/** Expand a typed query into catalogue tokens (dim/ডিম -> [egg]). */
export function expandSearchQuery(term: string): ExpandedToken[] {
  const words = tokenize(term);
  const out: ExpandedToken[] = [];
  for (let i = 0; i < words.length; i++) {
    const pair = i + 1 < words.length ? `${words[i]} ${words[i + 1]}` : "";
    if (pair && SEARCH_PHRASES[pair]) {
      for (const t of SEARCH_PHRASES[pair]) out.push({ token: t, viaSynonym: true });
      i++; continue;
    }
    const mapped = SEARCH_SYNONYMS[words[i]];
    out.push(mapped ? { token: mapped, viaSynonym: true } : { token: words[i], viaSynonym: false });
  }
  return out;
}

/** Expanded query as a phrase, e.g. "dim" -> "egg" (for Mongo regex search). */
export const expandedSearchPhrase = (term: string): string =>
  expandSearchQuery(term).map((t) => t.token).join(" ");

const wordsOf = (v: any): string[] =>
  String(v || "").toLowerCase().split(/[^a-z0-9\u0980-\u09FF]+/).filter(Boolean);

function fieldsOf(prod: any) {
  const name = String(prod?.name || "").toLowerCase();
  const sku = String(prod?.sku || "").toLowerCase();
  const barcode = String(prod?.barcode || "").toLowerCase();
  const packageSize = String(prod?.packageSize || "").toLowerCase();
  const category = String(prod?.category?.name || "").toLowerCase();
  const brand = String(prod?.brand?.name || "").toLowerCase();
  const tags: string[] = (Array.isArray(prod?.tags) ? prod.tags : []).map((t: any) => String(t || "").toLowerCase());
  return { name, sku, barcode, packageSize, category, brand, tags,
    all: [name, sku, barcode, packageSize, category, brand, ...tags] };
}

// A synonym-derived token must match a whole word (egg/eggs, not eggplant
// or "tea" inside "steam"); a directly typed token may be a word prefix so
// partial typing ("choco", "kitk") still matches while suggesting.
function tokenMatchesWord(word: string, t: ExpandedToken): boolean {
  if (t.viaSynonym)
    return word === t.token || word === `${t.token}s` || word === `${t.token}es`;
  return word.startsWith(t.token);
}

function tokenMatches(prod: any, f: ReturnType<typeof fieldsOf>, t: ExpandedToken): boolean {
  const words = f.all.flatMap(wordsOf);
  if (words.some((w) => tokenMatchesWord(w, t))) return true;
  // SKU/barcode/package fragments are typed as substrings, not words.
  return [f.sku, f.barcode, f.packageSize].some((v) => v && v.includes(t.token));
}

/**
 * Typed-search match: the original phrase as a substring (historic
 * behaviour, keeps SKU/brand phrase searches working) OR every expanded
 * token present somewhere in name/sku/package/category/brand/tags.
 */
export function catalogSearchMatch(prod: any, term: string): boolean {
  const raw = String(term || "").trim().toLowerCase();
  if (!raw) return true;
  const f = fieldsOf(prod);
  if (f.all.some((v) => v.includes(raw))) return true;
  const tokens = expandSearchQuery(raw);
  if (!tokens.length) return false;
  // No expanded-phrase substring shortcut: it would let "egg" match
  // "eggplant" and "tea" match "steam", bypassing the whole-word rule.
  return tokens.every((t) => tokenMatches(prod, f, t));
}

// Generic words where the product's own category is the intent: searching
// "chocolate" wants the Chocolate category, not anything chocolate-flavoured.
const GENERIC_TOKENS = new Set([
  "chocolate", "biscuit", "cookie", "egg", "rice", "oil", "soap", "shampoo",
  "tea", "coffee", "milk", "sugar", "salt", "flour", "cake", "chips",
  "noodles", "juice", "water", "butter", "cheese", "honey", "chicken", "fish",
]);
// Flavour-only carriers: demoted for a generic query unless the query asked
// for them too or the product really sits in the generic category (a KitKat
// chocolate wafer in Chocolate & Confectionery is still a chocolate).
const FLAVOUR_CARRIERS: Record<string, string[]> = {
  chocolate: ["biscuit", "cookie", "cookies", "wafer", "cake", "complan", "horlicks", "drink"],
  egg: ["noodle", "noodles", "cake", "biscuit", "cookie", "cookies"],
};

/** Relevance score for a typed query; higher ranks first. */
export function catalogSearchScore(prod: any, term: string): number {
  const raw = String(term || "").trim().toLowerCase();
  if (!raw) return 0;
  const f = fieldsOf(prod);
  const tokens = expandSearchQuery(raw);
  const phrase = tokens.map((t) => t.token).join(" ");
  const nameWords = wordsOf(f.name);
  const categoryWords = wordsOf(f.category);
  const brandWords = wordsOf(f.brand);
  const tagWords = f.tags.flatMap(wordsOf);
  let score = 0;
  if (f.name === phrase || f.name === raw) score += 120;
  else if (f.name.startsWith(phrase) || f.name.startsWith(raw)) score += 70;
  else if (phrase && f.name.includes(phrase)) score += 45;
  if (f.sku && (f.sku === raw || f.barcode === raw)) score += 120;
  for (const t of tokens) {
    const nameIdx = nameWords.findIndex((w) => tokenMatchesWord(w, t));
    if (nameIdx >= 0) score += 34 + Math.max(0, 14 - nameIdx * 5); // earlier in name = more central
    else if (f.name.includes(t.token)) score += 10;
    if (categoryWords.some((w) => tokenMatchesWord(w, t))) score += 30;
    if (brandWords.some((w) => tokenMatchesWord(w, t))) score += 24;
    if (tagWords.some((w) => tokenMatchesWord(w, t))) score += 14;
    if (f.sku.includes(t.token) || f.packageSize.includes(t.token)) score += 8;
  }
  const qset = new Set(tokens.map((t) => t.token));
  for (const g of GENERIC_TOKENS) {
    if (!qset.has(g)) continue;
    const inCategory = categoryWords.some((w) => w === g || w === `${g}s`);
    if (inCategory) score += 55;
    const carriers = FLAVOUR_CARRIERS[g] || [];
    const askedCarrier = carriers.some((c) => qset.has(c) || qset.has(c.replace(/s$/, "")));
    if (!inCategory && !askedCarrier && carriers.length) {
      const carrierHit = [...nameWords, ...categoryWords]
        .some((w: string) => carriers.includes(w));
      if (carrierHit) score -= 75;
    }
  }
  // Plain/short names beat variant-stuffed ones on near ties.
  score -= Math.min(6, Math.max(0, nameWords.length - 3));
  return score;
}
