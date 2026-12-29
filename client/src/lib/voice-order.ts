// King 2026-12-29: Bangla voice order. Pure parser + catalogue matcher so
// it is unit-testable without a microphone. Customer confirms before cart;
// this module never places an order.

import { rankVoiceMatches, VOICE_ACCEPT_CONFIDENCE, type VoiceMatch } from "./voice-fuzzy";
export type VoiceItem = {
  product: any;
  quantity: number;
  heard: string;
  unit?: string;
  score: number;
  confidence: number;
  alternatives: VoiceMatch[];
  ambiguous: boolean; // low confidence / close alternatives: customer must choose
};
export type VoiceParseResult = { items: VoiceItem[]; unmatched: string[]; transcript: string; suggestions: VoiceMatch[] };

const BN_DIGITS: Record<string, string> = { "০": "0", "১": "1", "২": "2", "৩": "3", "৪": "4", "৫": "5", "৬": "6", "৭": "7", "৮": "8", "৯": "9" };
const NUMBER_WORDS: Record<string, number> = {
  ek: 1, ekta: 1, ak: 1, akta: 1, one: 1, "এক": 1, "একটা": 1, "একটি": 1,
  dui: 2, duita: 2, two: 2, "দুই": 2, "দুইটা": 2, "দুটি": 2, "দুটো": 2,
  tin: 3, tinta: 3, three: 3, "তিন": 3, "তিনটা": 3,
  char: 4, charta: 4, four: 4, "চার": 4, "চারটা": 4,
  pach: 5, panch: 5, five: 5, "পাঁচ": 5, "পাঁচটা": 5,
  choy: 6, six: 6, "ছয়": 6, "ছয়টা": 6,
  sat: 7, seven: 7, "সাত": 7, "সাতটা": 7,
  at: 8, eight: 8, "আট": 8, "আটটা": 8,
  noy: 9, nine: 9, "নয়": 9, "নয়টা": 9,
  dosh: 10, ten: 10, "দশ": 10, "দশটা": 10,
  ordhek: 0.5, half: 0.5, "অর্ধেক": 0.5, "আধা": 0.5, adha: 0.5,
  der: 1.5, "দেড়": 1.5, arai: 2.5, "আড়াই": 2.5,
};
// Common spoken Bangla grocery words -> catalogue English words.
const SYNONYMS: Record<string, string> = {
  "ডিম": "egg", dim: "egg", "চাল": "rice", chal: "rice", "তেল": "oil", tel: "oil",
  "চিনি": "sugar", chini: "sugar", "লবণ": "salt", lobon: "salt", "আটা": "flour", ata: "flour",
  "ময়দা": "flour", moyda: "flour", "দুধ": "milk", dudh: "milk", "চা": "tea", cha: "tea",
  "বিস্কুট": "biscuit", biscut: "biscuit", "চকলেট": "chocolate", "সাবান": "soap", saban: "soap",
  "শ্যাম্পু": "shampoo", "ডাল": "lentil", dal: "lentil", "আলু": "potato", alu: "potato",
  "পেঁয়াজ": "onion", peyaj: "onion", "রসুন": "garlic", "মরিচ": "chilli", "হলুদ": "turmeric",
  "কফি": "coffee", "জুস": "juice", "পানি": "water", pani: "water", "নুডলস": "noodles",
  "চিপস": "chips", "কেক": "cake", "মাখন": "butter", "পনির": "cheese", "টুথপেস্ট": "toothpaste",
};
const UNITS = ["kg", "কেজি", "kilo", "gm", "gram", "গ্রাম", "g", "litre", "liter", "লিটার", "ml", "packet", "প্যাকেট", "pack", "ta", "টা", "ti", "টি", "piece", "pcs", "dozen", "ডজন", "hali", "হালি"];
const STOP = new Set(["ar", "and", "o", "ebong", "এবং", "আর", "দাও", "dao", "den", "দিন", "chai", "চাই", "lagbe", "লাগবে", "please", "kore", "করে", "the", "a", "an", "amake", "আমাকে", "order", "অর্ডার"]);

export function normalizeVoiceText(text: string): string {
  return String(text || "")
    .replace(/[০-৯]/g, (d) => BN_DIGITS[d] || d)
    .toLowerCase()
    .replace(/[.,!?;:।]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tokenize(text: string): string[] {
  return normalizeVoiceText(text).split(" ").filter(Boolean);
}

function parseNumberToken(tok: string): number | null {
  if (/^\d+(\.\d+)?$/.test(tok)) return Number(tok);
  if (tok in NUMBER_WORDS) return NUMBER_WORDS[tok];
  return null;
}

function productWords(p: any): string[] {
  const raw = `${p?.name || ""} ${p?.brand?.name || p?.brand || ""} ${p?.category?.name || ""}`;
  return tokenize(raw).filter((w) => w.length > 1 && !STOP.has(w));
}

function matchScore(queryWords: string[], p: any): number {
  const words = productWords(p);
  if (!words.length || !queryWords.length) return 0;
  let score = 0;
  for (const q of queryWords) {
    const mapped = SYNONYMS[q] || q;
    if (words.includes(mapped)) score += 3;
    else if (words.some((w) => w.startsWith(mapped) || mapped.startsWith(w))) score += 1.5;
    else if (mapped.length >= 4 && words.some((w) => w.includes(mapped) || mapped.includes(w))) score += 1;
  }
  // Prefer shorter names when the same words match (plain product over variant).
  return score - Math.min(1, words.length / 20);
}

type Segment = { qty: number; unit?: string; words: string[]; heard: string };

export function parseSegments(transcript: string): Segment[] {
  const tokens = tokenize(transcript);
  const segments: Segment[] = [];
  let current: Segment | null = null;
  const push = () => { if (current && current.words.length) segments.push(current); current = null; };
  for (const tok of tokens) {
    const num = parseNumberToken(tok);
    if (num !== null) {
      // A new number after product words starts a new item: "2 dim 1 kg chal".
      if (current && current.words.length) push();
      if (!current) current = { qty: num, words: [], heard: tok };
      else current.qty = num;
      continue;
    }
    if (UNITS.includes(tok)) {
      if (!current) current = { qty: 1, words: [], heard: tok };
      current.unit = tok;
      current.heard += ` ${tok}`;
      continue;
    }
    if (STOP.has(tok)) { if (current?.words.length) push(); continue; }
    if (!current) current = { qty: 1, words: [], heard: tok };
    else current.heard += ` ${tok}`;
    current.words.push(tok);
  }
  push();
  return segments;
}

export function parseVoiceOrder(transcript: string, products: any[]): VoiceParseResult {
  const items: VoiceItem[] = [];
  const unmatched: string[] = [];
  const suggestions: VoiceMatch[] = [];
  for (const seg of parseSegments(transcript)) {
    const rank = rankVoiceMatches(seg.words, products || [], SYNONYMS);
    const best = rank.best;
    if (!best || best.confidence < VOICE_ACCEPT_CONFIDENCE) {
      unmatched.push(seg.heard.trim());
      if (best && best.confidence >= 0.3) suggestions.push(best, ...rank.alternatives.slice(0, 2));
      continue;
    }
    let qty = seg.qty;
    if (seg.unit === "dozen" || seg.unit === "ডজন") qty = seg.qty * 12;
    if (seg.unit === "hali" || seg.unit === "হালি") qty = seg.qty * 4;
    qty = Math.max(1, Math.round(qty));
    const existing = items.find((i) => i.product._id === best.product._id && !i.ambiguous && !rank.ambiguous);
    if (existing) existing.quantity += qty;
    else items.push({ product: best.product, quantity: qty, heard: seg.heard.trim(), unit: seg.unit, score: best.confidence * 3, confidence: best.confidence, alternatives: rank.alternatives, ambiguous: rank.ambiguous });
  }
  return { items, unmatched, transcript, suggestions };
}

// Product-aware score of a recognition alternative (for maxAlternatives pick).
export function voiceTranscriptScore(transcript: string, products: any[]): number {
  const r = parseVoiceOrder(transcript, products);
  return r.items.reduce((s, i) => s + i.confidence, 0) - r.unmatched.length * 0.5;
}
