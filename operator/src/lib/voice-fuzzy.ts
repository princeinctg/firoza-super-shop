// King 2026-12-29 ADVANCED AI VOICE: product-aware fuzzy matching shared
// (copied per panel — no shared package). Handles Bangladeshi accent /
// pronunciation variants, Bangla-English mixed speech, low confidence with
// alternatives. Never silently maps uncertain speech to an unrelated product:
// callers must confirm when `ambiguous` or confidence is low.

export type VoiceMatch = { product: any; confidence: number; matchedWords: string[] };
export type VoiceRanking = { best: VoiceMatch | null; alternatives: VoiceMatch[]; ambiguous: boolean };

// Whole-word pronunciation variants heard from Bangladeshi speakers /
// browser speech recognition mis-hearings -> catalogue word.
const VARIANTS: Record<string, string> = {
  kitket: "kitkat", kitkate: "kitkat", kitkat: "kitkat",
  choklet: "chocolate", choklate: "chocolate", coklet: "chocolate", chocolate: "chocolate",
  biskit: "biscuit", biskut: "biscuit", biscut: "biscuit", biscuit: "biscuit",
  shampu: "shampoo", sampu: "shampoo", shampoo: "shampoo",
  kurkuri: "kurkure", kurkure: "kurkure", korkore: "kurkure",
  dim: "egg", deem: "egg", dheem: "egg", anda: "egg",
  chal: "rice", caul: "rice", chaul: "rice",
  tel: "oil", tail: "oil", chini: "sugar", ceeni: "sugar",
  lobon: "salt", labon: "salt", saban: "soap", shaban: "soap",
  dudh: "milk", doodh: "milk", cha: "tea", caa: "tea",
  alu: "potato", aalu: "potato", peyaj: "onion", piaj: "onion", peaj: "onion",
  ata: "flour", moyda: "flour", maida: "flour",
  nesle: "nestle", nestle: "nestle", "nestlé": "nestle",
  pran: "pran", praan: "pran", akij: "akij", aakij: "akij",
  uniliver: "unilever", unilever: "unilever",
  pepsi: "pepsi", cok: "coke", kok: "coke",
  nodules: "noodles", nuduls: "noodles", noodles: "noodles",
  chips: "chips", cips: "chips", kek: "cake", cake: "cake",
  kofi: "coffee", coffee: "coffee", jus: "juice", juice: "juice",
  pani: "water", paani: "water", dal: "lentil", daal: "lentil",
  sabun: "soap", tothpest: "toothpaste", toothpest: "toothpaste",
  complan: "complan", komplan: "complan",
  horlicks: "horlicks", horliks: "horlicks",
  maggi: "maggi", megi: "maggi", mr: "mr",
  firoza: "firoza", feroza: "firoza",
};


// King 2026-12-29: "Tare bangla buja brain daw" — Bangla brain dictionary.
// Bangla script + Roman + pronunciation/mis-hearing variants -> catalogue
// English term. Used by every panel through rankVoiceMatches.
export const BANGLA_BRAIN: Record<string, string> = {
  "ডিম":"egg", dim:"egg", deem:"egg", dheem:"egg", anda:"egg", "আন্ডা":"egg", eggs:"egg", egg:"egg",
  "চাল":"rice", chal:"rice", chaul:"rice", caul:"rice", "ভাত":"rice", bhat:"rice",
  "তেল":"oil", tel:"oil", tail:"oil", "সয়াবিন":"soyabean", soyabin:"soyabean",
  "লবণ":"salt", lobon:"salt", labon:"salt", "নুন":"salt", nun:"salt",
  "চিনি":"sugar", chini:"sugar", ceeni:"sugar", "গুড়":"jaggery", gur:"jaggery",
  "আটা":"flour", ata:"flour", "ময়দা":"flour", moyda:"flour", maida:"flour", "সুজি":"semolina", suji:"semolina",
  "দুধ":"milk", dudh:"milk", doodh:"milk", "দই":"yogurt", doi:"yogurt", "মাখন":"butter", makhon:"butter",
  "পনির":"cheese", ponir:"cheese", "ঘি":"ghee", ghee:"ghee", "মধু":"honey", modhu:"honey",
  "চা":"tea", cha:"tea", caa:"tea", "কফি":"coffee", kofi:"coffee", coffee:"coffee",
  "বিস্কুট":"biscuit", biscut:"biscuit", biskit:"biscuit", biskut:"biscuit", biscuit:"biscuit", biscuits:"biscuit",
  "চকলেট":"chocolate", choklet:"chocolate", choklate:"chocolate", coklet:"chocolate", chocolate:"chocolate", chocolates:"chocolate",
  "সাবান":"soap", saban:"soap", shaban:"soap", sabun:"soap", "শ্যাম্পু":"shampoo", shampu:"shampoo", sampu:"shampoo", shampoo:"shampoo", eg:"egg",
  "মুরগি":"chicken", murgi:"chicken", "মাছ":"fish", mach:"fish", maach:"fish",
  "আলু":"potato", alu:"potato", aalu:"potato", "পেঁয়াজ":"onion", peyaj:"onion", piaj:"onion", peaj:"onion",
  "রসুন":"garlic", roshun:"garlic", rosun:"garlic", "মরিচ":"chilli", morich:"chilli", moric:"chilli",
  "হলুদ":"turmeric", holud:"turmeric", "আদা":"ginger", ada:"ginger", "জিরা":"cumin", jira:"cumin",
  "ধনিয়া":"coriander", dhonia:"coriander", "এলাচ":"cardamom", elach:"cardamom", "দারচিনি":"cinnamon", darchini:"cinnamon",
  "লবঙ্গ":"clove", lobongo:"clove", "তেজপাতা":"bay", tejpata:"bay", "সরিষা":"mustard", sorisha:"mustard", shorisha:"mustard",
  "বাদাম":"nut", badam:"nut", "কাজু":"cashew", kaju:"cashew", "কিসমিস":"raisin", kismis:"raisin",
  "খেজুর":"date", khejur:"date", "আম":"mango", aam:"mango", "কলা":"banana", kola:"banana",
  "আপেল":"apple", apel:"apple", "কমলা":"orange", komola:"orange", "লেবু":"lemon", lebu:"lemon",
  "আনারস":"pineapple", anaros:"pineapple", "তরমুজ":"watermelon", tormuj:"watermelon", "পেঁপে":"papaya", pepe:"papaya",
  "বেগুন":"brinjal", begun:"brinjal", "কুমড়া":"pumpkin", kumra:"pumpkin", "লাউ":"gourd", lau:"gourd",
  "করলা":"bitter", korola:"bitter", "ফুলকপি":"cauliflower", fulkopi:"cauliflower", "বাঁধাকপি":"cabbage", badhakopi:"cabbage",
  "গাজর":"carrot", gajor:"carrot", "শসা":"cucumber", shosha:"cucumber", "টমেটো":"tomato", tomato:"tomato",
  "মাংস":"meat", mangsho:"meat", mangso:"meat", "গরু":"beef", goru:"beef", "খাসি":"mutton", khashi:"mutton", khasi:"mutton",
  "চিংড়ি":"shrimp", chingri:"shrimp", "ইলিশ":"hilsa", ilish:"hilsa",
  "ডাল":"lentil", dal:"lentil", daal:"lentil", "ছোলা":"chickpea", chola:"chickpea", "মটর":"peas", motor:"peas",
  "মুড়ি":"muri", muri:"muri", "চিড়া":"chira", chira:"chira", "চানাচুর":"chanachur", chanachur:"chanachur",
  "নুডলস":"noodles", nuduls:"noodles", nodules:"noodles", "পাস্তা":"pasta", pasta:"pasta",
  "জুস":"juice", jus:"juice", "পানি":"water", pani:"water", paani:"water",
  "কেক":"cake", kek:"cake", "চিপস":"chips", cips:"chips", chips:"chips",
  "টুথপেস্ট":"toothpaste", tothpest:"toothpaste", "ক্রিম":"cream", cream:"cream",
  "লোশন":"lotion", lotion:"lotion", "পারফিউম":"perfume", perfume:"perfume",
  "ডায়াপার":"diaper", diaper:"diaper", "টিস্যু":"tissue", tissue:"tissue",
  "কিটক্যাট":"kitkat", kitket:"kitkat", kitkate:"kitkat", "কুরকুরে":"kurkure", kurkuri:"kurkure", korkore:"kurkure",
};
// Two-word Bangla phrases -> catalogue words (checked before single words).
export const BANGLA_PHRASES: Record<string, string[]> = {
  "sorishar tel":["mustard","oil"], "সরিষার তেল":["mustard","oil"], "shorishar tel":["mustard","oil"],
  "chuler tel":["hair","oil"], "চুলের তেল":["hair","oil"],
  "narkel tel":["coconut","oil"], "নারকেল তেল":["coconut","oil"],
  "gorur mangsho":["beef"], "গরুর মাংস":["beef"], "khashir mangsho":["mutton"], "খাসির মাংস":["mutton"],
  "kacha morich":["green","chilli"], "কাঁচা মরিচ":["green","chilli"],
  "gol morich":["black","pepper"], "গোল মরিচ":["black","pepper"],
  "sukna morich":["dry","chilli"], "শুকনা মরিচ":["dry","chilli"],
};
export function expandBanglaBrain(words: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < (words || []).length; i++) {
    const pair = i + 1 < words.length ? `${String(words[i]).toLowerCase()} ${String(words[i + 1]).toLowerCase()}` : "";
    if (pair && BANGLA_PHRASES[pair]) { out.push(...BANGLA_PHRASES[pair]); i++; continue; }
    const w = String(words[i] || "").toLowerCase();
    out.push(BANGLA_BRAIN[w] || w);
  }
  return out.filter(Boolean);
}

export function foldPhonetic(word: string): string {
  let w = String(word || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  if (VARIANTS[w]) return VARIANTS[w];
  if (BANGLA_BRAIN[w]) return BANGLA_BRAIN[w];
  w = w.replace(/(s|es)$/, (m) => (w.length > 3 ? "" : m));
  w = w
    .replace(/ph/g, "f").replace(/bh/g, "b").replace(/dh/g, "d")
    .replace(/th/g, "t").replace(/kh/g, "k").replace(/gh/g, "g")
    .replace(/jh/g, "j").replace(/ch/g, "c").replace(/sh/g, "s")
    .replace(/v/g, "b").replace(/z/g, "j").replace(/q/g, "k")
    .replace(/x/g, "ks").replace(/ee/g, "i").replace(/oo/g, "u")
    .replace(/ai/g, "e").replace(/au/g, "o")
    .replace(/(.)\1+/g, "$1") // doubled letters: kitkatt -> kitkat-ish
    .replace(/h(?=[bcdfgjklmnpqrstbwxz]|$)/g, "")
    .replace(/e$/, "");
  return BANGLA_BRAIN[w] || VARIANTS[w] || w;
}

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

export function tokenSimilarity(a: string, b: string): number {
  const fa = foldPhonetic(a), fb = foldPhonetic(b);
  if (!fa || !fb) return 0;
  if (fa === fb) return 1;
  if (fa.length >= 3 && fb.length >= 3 && (fa.startsWith(fb) || fb.startsWith(fa))) return 0.85;
  const d = levenshtein(fa, fb);
  const sim = 1 - d / Math.max(fa.length, fb.length);
  // Short words need near-exact; long words tolerate accent errors.
  const floor = Math.max(fa.length, fb.length) <= 3 ? 0.9 : 0.55;
  return sim >= floor ? sim : 0;
}

const wordsOf = (v: any): string[] =>
  String(v || "").toLowerCase().replace(/[.,!?;:।]/g, " ").split(/\s+/).filter((w) => w.length > 1);

export function productVocabulary(products: any[]): string[] {
  const set = new Set<string>();
  for (const p of products || []) {
    for (const w of [...wordsOf(p?.name), ...wordsOf(p?.brand?.name || p?.brand), ...wordsOf(p?.category?.name)])
      set.add(foldPhonetic(w));
  }
  return Array.from(set);
}

// Rank catalogue products against spoken words. Confidence 0..1.
// Brand/category exact hits boost; every spoken word must find a home or
// confidence drops (coverage), so unrelated speech stays low.
export function rankVoiceMatches(
  queryWords: string[],
  products: any[],
  synonyms: Record<string, string> = {},
  limit = 4,
): VoiceRanking {
  const query = expandBanglaBrain(queryWords || []).map((w) => synonyms[w] || w).filter(Boolean);
  if (!query.length || !products?.length) return { best: null, alternatives: [], ambiguous: false };
  const scored: VoiceMatch[] = [];
  for (const p of products) {
    const nameWords = wordsOf(p?.name);
    const brandWords = wordsOf(p?.brand?.name || p?.brand);
    const catWords = [...wordsOf(p?.category?.name), ...wordsOf(p?.category?.slug), ...wordsOf(Array.isArray(p?.tags) ? p.tags.join(" ") : p?.tags)];
    const all = [...nameWords, ...brandWords, ...catWords];
    if (!all.length) continue;
    let sum = 0; const matchedWords: string[] = [];
    for (const q of query) {
      let bestSim = 0; let bestWord = "";
      for (const w of all) {
        let sim = tokenSimilarity(q, w);
        if (sim === 1 && (brandWords.includes(w) || catWords.includes(w))) sim = 1; // exact brand/category counts full
        if (sim > bestSim) { bestSim = sim; bestWord = w; }
      }
      sum += bestSim;
      if (bestSim >= 0.55) matchedWords.push(bestWord);
    }
    let confidence = sum / query.length;
    // King: "chocolate bolle biscuit dekhay" — category-aware ranking.
    // A generic spoken word must land in its own category first; a
    // chocolate biscuit is not a chocolate unless biscuit was spoken.
    const qset = new Set(query.map((q) => foldPhonetic(q)));
    const catText = catWords.map((w) => foldPhonetic(w)).join(" ");
    const nameText = nameWords.map((w) => foldPhonetic(w)).join(" ");
    const GENERIC = ["chocolate","biscuit","egg","rice","oil","soap","shampoo","tea","coffee","milk","sugar","salt","flour","cake","chips","noodles","juice","water","butter","cheese","honey","chicken","fish"];
    for (const g of GENERIC) {
      if (!qset.has(g)) continue;
      if (catText.split(" ").includes(g)) confidence += 0.18;
      else if (nameText.split(" ").includes(g)) confidence += 0.08;
    }
    if (qset.has("chocolate") && !qset.has("biscuit") && !qset.has("cookie") && !qset.has("cake")) {
      if (/biscuit|cookie|wafer|cake/.test(catText) || /\b(biscuit|cookie|wafer|cake)\b/.test(nameText)) confidence -= 0.28;
      if (/chocolate/.test(catText)) confidence += 0.12;
    }
    if (qset.has("biscuit") && !qset.has("chocolate")) {
      if (/biscuit|cookie/.test(catText) || /\b(biscuit|cookie)\b/.test(nameText)) confidence += 0.12;
      else if (/chocolate/.test(catText)) confidence -= 0.2;
    }
    if (qset.has("egg") && /\begg\b/.test(nameText)) confidence += 0.15;
    // Prefer plain/short product names on ties (variant overkill penalty).
    confidence -= Math.min(0.05, Math.max(0, nameWords.length - 3) * 0.01);
    if (confidence > 0.2) scored.push({ product: p, confidence: Math.max(0, Math.min(1, confidence)), matchedWords });
  }
  scored.sort((a, b) => b.confidence - a.confidence);
  const top = scored.slice(0, limit);
  const best = top[0] || null;
  const second = top[1];
  const ambiguous = !!best && (best.confidence < 0.65 || (!!second && second.confidence >= best.confidence - 0.08 && second.confidence >= 0.5));
  return { best, alternatives: top.slice(1), ambiguous };
}

export const VOICE_ACCEPT_CONFIDENCE = 0.45;

// Mic audio processing: noise suppression + echo cancellation + automatic
// gain control (helps low-volume speech) where the browser supports it.
// Warming the mic also surfaces the permission prompt clearly on tap.
// NOTE: browser SpeechRecognition does its own audio path; these constraints
// help permission/AGC on Android Chrome but cannot guarantee recognition in
// noise — UI must say so honestly.
export const MIC_AUDIO_CONSTRAINTS: MediaStreamConstraints = {
  audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
};

export async function warmMicrophone(): Promise<"ok" | "denied" | "unsupported"> {
  try {
    // In Firoza app, ask Android RECORD_AUDIO via native bridge first
    // (King: app permission prompt was not appearing).
    try { (window as any).FirozaNative?.requestMicrophonePermission?.(); } catch {}
    if (!navigator?.mediaDevices?.getUserMedia) return "unsupported";
    const stream = await navigator.mediaDevices.getUserMedia(MIC_AUDIO_CONSTRAINTS);
    stream.getTracks().forEach((t) => t.stop());
    return "ok";
  } catch (e: any) {
    return e?.name === "NotAllowedError" || e?.name === "SecurityError" ? "denied" : "unsupported";
  }
}

// Pick the recognition alternative whose parse scores best (product-aware),
// instead of blindly trusting alternative[0] in noise.
export function pickBestTranscript(alternatives: string[], score: (t: string) => number): string {
  const list = (alternatives || []).filter(Boolean);
  if (!list.length) return "";
  let best = list[0], bestScore = -Infinity;
  for (const t of list) { const s = score(t); if (s > bestScore) { bestScore = s; best = t; } }
  return best;
}
