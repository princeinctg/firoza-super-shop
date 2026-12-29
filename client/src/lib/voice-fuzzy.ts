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

export function foldPhonetic(word: string): string {
  let w = String(word || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  if (VARIANTS[w]) return VARIANTS[w];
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
  return VARIANTS[w] || w;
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
  const query = (queryWords || []).map((w) => synonyms[w] || w).filter(Boolean);
  if (!query.length || !products?.length) return { best: null, alternatives: [], ambiguous: false };
  const scored: VoiceMatch[] = [];
  for (const p of products) {
    const nameWords = wordsOf(p?.name);
    const brandWords = wordsOf(p?.brand?.name || p?.brand);
    const catWords = wordsOf(p?.category?.name);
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
