"use client";
// King 2026-12-29: Admin/Operator Bangla voice product/price.
// Speak -> preview -> tap confirm. Never auto-saves a price.
import { useEffect, useRef, useState } from "react";
import { Mic, X, Loader2, Keyboard, Check, Pencil } from "lucide-react";
import { taka } from "@/lib/api";
import { useLang } from "@/lib/i18n";
import { parseVoiceProduct, type VoiceProductResult } from "@/lib/voice-product";
import { warmMicrophone, pickBestTranscript } from "@/lib/voice-fuzzy";
import { optimizedImage, onImageError } from "@/lib/image";

// King 2026-12-29: voice result-e product pic dekhale chinte sohoj.
const voiceImgOf = (p: any): string => {
  const raw = Array.isArray(p?.images) ? p.images[0] : p?.image;
  return (typeof raw === "string" ? raw : raw?.url || raw?.src || "") || "";
};
const voiceGramOf = (p: any): string => {
  const g = String(p?.packageSize || "").trim();
  return g && !String(p?.name || "").toLowerCase().includes(g.toLowerCase()) ? g : "";
};
function VoiceThumb({ product, size = "w-16 h-16" }: { product: any; size?: string }) {
  const src = voiceImgOf(product);
  return src ? (
    <img decoding="async" loading="lazy" src={optimizedImage(src, 160)} onError={onImageError(src)} alt={product?.name || ""} className={`${size} rounded-2xl object-cover bg-white border border-purple-100 shrink-0`} />
  ) : (
    <span aria-hidden="true" className={`${size} rounded-2xl bg-purple-50 dark:bg-purple-950/40 border border-purple-100 shrink-0 flex items-center justify-center text-2xl`}>🛍️</span>
  );
}

function speakBn(text: string) {
  try {
    if (!("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "bn-BD";
    const v = window.speechSynthesis.getVoices().find((x) => x.lang?.toLowerCase().startsWith("bn"));
    if (v) u.voice = v;
    window.speechSynthesis.speak(u);
  } catch {}
}

export default function VoiceProduct({ items, cats, brands, onFill, onPriceUpdate }: {
  items: any[]; cats: any[]; brands: any[];
  onFill: (r: VoiceProductResult) => void;
  onPriceUpdate: (r: VoiceProductResult) => Promise<void>;
}) {
  const { lang } = useLang();
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
  const micDeniedMsg = () => {
    const inApp = typeof window !== "undefined" && (!!(window as any).FirozaNative || /; wv\)/.test(navigator.userAgent || ""));
    return inApp
      ? L("অ্যাপে মাইকের অনুমতি নেই, তাই ভয়েস চলবে না। ওয়েব ব্রাউজারে খুলে ভয়েস দিন, অথবা নিচে লিখে দিন — লিখলেও একইভাবে বুঝবে।", "This app has no microphone permission, so voice will not work here. Open in a web browser for voice, or type below — typing works the same way.")
      : L("ব্রাউজারে মাইকের অনুমতি দিন (Allow চাপুন), তারপর আবার বলুন। না হলে নিচে লিখে দিন।", "Allow microphone permission in the browser (tap Allow), then speak again. Or type below.");
  };
  const [open, setOpen] = useState(false);
  const [listening, setListening] = useState(false);
  const [busy, setBusy] = useState(false);
  const [transcript, setTranscript] = useState("");
  const [typed, setTyped] = useState("");
  const [result, setResult] = useState<VoiceProductResult | null>(null);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const [continuous, setContinuous] = useState(false);
  const recRef = useRef<any>(null);
  const supported = typeof window !== "undefined" && !!((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);
  useEffect(() => () => { try { recRef.current?.stop(); } catch {} }, []);

  function understand(text: string) {
    setTranscript(text); setError(""); setDone("");
    const r = parseVoiceProduct(text, { products: items, categories: cats, brands });
    setResult(r);
    if (r.name && r.price !== null) speakBn(`${r.name}, দাম ${r.price} টাকা বুঝেছি। ঠিক থাকলে নিশ্চিত করুন চাপুন।`);
    else speakBn("পুরোটা বুঝতে পারিনি। নাম আর দাম আবার বলুন।");
  }

  async function startListening() {
    if (listening) { try { recRef.current?.stop(); } catch {} setListening(false); if (transcript.trim()) understand(transcript.trim()); return; }
    setError(""); setDone("");
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) { setError(L("এই ফোন/ব্রাউজারে ভয়েস কাজ করে না। নিচে লিখে দিন।", "Voice not supported here. Type below.")); return; }
    const mic = await warmMicrophone(); // noise suppression + AGC + permission
    if (mic === "denied") { setError(micDeniedMsg()); return; }
    try {
      const rec = new SR();
      recRef.current = rec;
      rec.lang = "bn-BD"; rec.interimResults = true;
      rec.continuous = continuous;
      rec.maxAlternatives = 5; // King: one internal High (low-voice) setting, no UI option
      rec.onresult = (e: any) => {
        let live = "";
        for (let i = 0; i < e.results.length; i++) live += e.results[i][0].transcript;
        setTranscript(live);
        const last = e.results[e.results.length - 1];
        if (last.isFinal && !continuous) {
          const alts: string[] = [];
          for (let i = 0; i < last.length; i++) alts.push(last[i].transcript);
          const text = alts.length > 1
            ? pickBestTranscript(alts, (t) => { const r = parseVoiceProduct(t, { products: items, categories: cats, brands }); return r.confidence + (r.price !== null ? 0.5 : 0); })
            : live;
          understand(text);
        }
      };
      rec.onerror = (e: any) => {
        setListening(false);
        setError(e?.error === "not-allowed"
          ? micDeniedMsg()
          : e?.error === "no-speech"
            ? L("শব্দ পাইনি — ফোন কাছে ধরে আবার বলুন।", "No speech heard — hold phone closer and retry.")
            : L("শুনতে পারিনি। আবার বলুন বা নিচে লিখুন।", "Could not hear. Speak again or type."));
      };
      rec.onend = () => setListening(false);
      setListening(true);
      rec.start();
    } catch { setListening(false); setError(L("ভয়েস শুরু হয়নি। নিচে লিখে দিন।", "Voice could not start. Type below.")); }
  }

  async function confirmPriceUpdate() {
    if (!result?.matched || result.price === null || busy) return;
    setBusy(true); setError("");
    try {
      await onPriceUpdate(result);
      setDone(L(`✅ ${result.matched.name} দাম ${taka(result.price)} হয়েছে`, `✅ ${result.matched.name} price set to ${taka(result.price)}`));
      speakBn("দাম আপডেট হয়েছে।");
    } catch (e: any) { setError(e?.message || L("দাম আপডেট হয়নি। আবার চেষ্টা করুন।", "Price update failed. Try again.")); }
    finally { setBusy(false); }
  }

  const patch = (p: Partial<VoiceProductResult>) => setResult((r) => (r ? { ...r, ...p } : r));
  const field = "w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2.5 text-base min-w-0";

  return (
    <>
      <button type="button" onClick={() => setOpen(true)}
        className="flex items-center gap-2 rounded-full bg-purple-700 text-white font-extrabold shadow px-4 py-2.5 min-h-11 active:scale-95 transition">
        <Mic size={20} aria-hidden="true" /> {L("ভয়েসে দাম/পণ্য", "Voice price/product")}
      </button>
      {open && (
        <div className="fixed inset-0 z-[90] bg-black/50 flex items-start justify-center overflow-hidden p-2 pt-[max(0.5rem,env(safe-area-inset-top))] pb-[max(5.5rem,env(safe-area-inset-bottom))]" role="dialog" aria-modal="true">
          <div className="bg-white dark:bg-slate-900 w-full max-w-lg max-h-[calc(100dvh-6rem)] overflow-y-auto rounded-3xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-extrabold">🎙️ {L("ভয়েসে পণ্য / দাম", "Voice product / price")}</h2>
              <button type="button" onClick={() => { setOpen(false); try { recRef.current?.stop(); } catch {} }} aria-label={L("বন্ধ করুন", "Close")} className="p-2 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800"><X size={22} /></button>
            </div>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              {L("বলুন — যেমন: “KitKat 40 gram 60 taka stock 20” বা “dim 12 taka”। সেভের আগে দেখে নিশ্চিত করবেন, নিজে নিজে সেভ হবে না।",
                 "Say e.g. “KitKat 40 gram 60 taka stock 20” or “dim 12 taka”. You confirm before saving — never auto-saved.")}
            </p>
            <button type="button" onClick={startListening} disabled={busy}
              className={`w-full min-h-16 rounded-2xl font-extrabold text-white text-lg flex items-center justify-center gap-3 active:scale-[.98] transition ${listening ? "bg-red-500 animate-pulse" : "bg-purple-700"} disabled:opacity-60`}>
              {busy ? <Loader2 className="animate-spin" /> : <Mic size={28} />}
              {listening ? L("শুনছি… থামাতে চাপুন", "Listening… tap to stop") : L("মাইক চেপে বলুন", "Tap mic and speak")}
            </button>
            {listening && (
              <div className="flex items-end justify-center gap-1 h-8" aria-hidden="true">
                {[0,1,2,3,4,5,6].map((i) => <span key={i} className="w-1.5 rounded bg-purple-600 animate-pulse" style={{ height: `${10 + ((i * 7) % 20)}px`, animationDelay: `${i * 120}ms` }} />)}
              </div>
            )}
            <div className="flex flex-wrap items-center gap-3 text-sm font-semibold">
              <label className="flex items-center gap-1.5">
                <input type="checkbox" checked={continuous} onChange={(e) => setContinuous(e.target.checked)} />
                {L("একটানা শুনুন (আমি চাপলে থামবে)", "Keep listening (tap to stop)")}
              </label>
            </div>
            <p className="text-xs text-slate-500">{L("শোরগোলে ১০০% ঠিক বোঝার গ্যারান্টি নেই — ভুল হলে ঠিক করে বা আবার বলে নিন।", "No 100% guarantee in noise — edit or retry if wrong.")}</p>
            {!supported && <p className="text-sm font-semibold text-amber-700 bg-amber-50 dark:bg-amber-950/40 rounded-xl px-3 py-2">{L("এই ফোন/ব্রাউজারে ভয়েস সাপোর্ট নেই। নিচে লিখে দিলেও একইভাবে বুঝবে।", "Voice not supported here. Typing works the same.")}</p>}
            {transcript && (
              <div className="flex gap-2">
                <input value={transcript} onChange={(e) => setTranscript(e.target.value)} aria-label={L("শোনা কথা ঠিক করুন", "Edit heard words")}
                  className="flex-1 min-w-0 text-sm bg-slate-50 dark:bg-slate-800 rounded-xl px-3 py-2 border border-slate-200 dark:border-slate-700" />
                <button type="button" onClick={() => transcript.trim() && understand(transcript.trim())} className="rounded-xl border border-purple-300 text-purple-700 dark:text-purple-300 font-bold px-3 text-sm">{L("আবার বুঝুন", "Re-check")}</button>
              </div>
            )}
            {error && <p className="text-sm font-semibold text-red-600 bg-red-50 dark:bg-red-950/40 rounded-xl px-3 py-2">{error}</p>}
            {done && <p className="text-sm font-bold text-green-700 bg-green-50 dark:bg-green-950/40 rounded-xl px-3 py-2">{done}</p>}
            <div className="flex gap-2">
              <input value={typed} onChange={(e) => setTyped(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (typed.trim()) understand(typed.trim()); } }}
                placeholder={L("অথবা লিখুন: KitKat 40 gram 60 taka stock 20", "Or type: KitKat 40 gram 60 taka stock 20")}
                className="flex-1 min-w-0 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-3 text-base" />
              <button type="button" onClick={() => typed.trim() && understand(typed.trim())} className="rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 font-bold px-4 flex items-center gap-1.5">
                <Keyboard size={18} /> {L("বুঝুন", "Understand")}
              </button>
            </div>

            {result && (
              <div className="space-y-3 rounded-2xl border border-purple-200 dark:border-purple-800 p-4">
                <h3 className="font-extrabold">{L("আমি বুঝেছি — চেক করুন:", "I understood — check:")}</h3>
                {result.matched
                  ? <div className="flex items-center gap-3 text-sm font-semibold text-purple-700 bg-purple-50 dark:bg-purple-950/40 rounded-2xl p-2"><VoiceThumb product={result.matched} /><span className="flex-1 min-w-0">🔎 {L("আগের পণ্য পেয়েছি:", "Existing product:")} <b>{result.matched.name}</b>{voiceGramOf(result.matched) ? <> · {voiceGramOf(result.matched)}</> : null} — {L("এখন দাম", "now")} {taka(result.matched.price)}</span></div>
                  : <p className="text-sm font-semibold text-amber-700 bg-amber-50 dark:bg-amber-950/40 rounded-xl px-3 py-2">{L("নতুন পণ্য মনে হচ্ছে — ফর্মে বসিয়ে ছবি দিয়ে সেভ করুন।", "Looks like a new product — fill the form, add a photo, then save.")}</p>}
                <label className="block text-sm font-bold">{L("নাম", "Name")}
                  <input className={field} value={result.name} onChange={(e) => patch({ name: e.target.value })} /></label>
                <div className="grid grid-cols-2 gap-3">
                  <label className="block text-sm font-bold">{L("দাম (৳)", "Price (৳)")}
                    <input className={field} type="number" min="0" value={result.price ?? ""} onChange={(e) => patch({ price: e.target.value === "" ? null : Number(e.target.value) })} /></label>
                  <label className="block text-sm font-bold">{L("স্টক", "Stock")}
                    <input className={field} type="number" min="0" value={result.stock ?? ""} onChange={(e) => patch({ stock: e.target.value === "" ? null : Number(e.target.value) })} /></label>
                  <label className="block text-sm font-bold">{L("ওজন/সাইজ", "Size")}
                    <input className={field} value={result.packageSize} placeholder="40gm" onChange={(e) => patch({ packageSize: e.target.value })} /></label>
                  <label className="block text-sm font-bold">{L("ক্যাটাগরি / ব্র্যান্ড", "Category / Brand")}
                    <input className={field} readOnly value={[result.category?.name, result.brand?.name].filter(Boolean).join(" / ")} placeholder="—" /></label>
                </div>
                {result.ambiguous && result.matched && (
                  <div className="space-y-2">
                    <p className="text-sm font-bold text-amber-700">{L("নিশ্চিত না — কোন পণ্যটা?", "Not sure — which product?")}</p>
                    <div className="space-y-2">
                      {[result.matched, ...result.alternatives].map((prod: any) => (
                        <button key={prod._id} type="button" onClick={() => patch({ matched: prod, name: prod.name, category: prod.category || result.category, brand: prod.brand || result.brand, ambiguous: false })}
                          className={`w-full flex items-center gap-3 rounded-2xl p-2 text-left border active:scale-[.99] transition ${prod._id === result.matched._id ? "bg-purple-700 text-white border-transparent" : "border-purple-300 text-purple-700 dark:text-purple-300 bg-white dark:bg-slate-900"}`}>
                          <VoiceThumb product={prod} size="w-14 h-14" />
                          <span className="flex-1 min-w-0"><span className="block font-bold">{prod.name}</span><span className="block text-sm opacity-90">{[voiceGramOf(prod), taka(prod.effectivePrice ?? prod.price)].filter(Boolean).join(" · ")}</span></span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                {result.warnings.includes("price") && <p className="text-sm font-semibold text-red-600">{L("দাম বুঝিনি — উপরে দাম লিখুন বা আবার বলুন।", "Price not understood — type it above or speak again.")}</p>}
                {result.matched && !result.ambiguous && result.price !== null && result.price > 0 && (
                  <button type="button" disabled={busy} onClick={confirmPriceUpdate}
                    className="w-full min-h-14 rounded-2xl bg-green-600 text-white font-extrabold text-base flex items-center justify-center gap-2 active:scale-[.98] disabled:opacity-60">
                    {busy ? <Loader2 className="animate-spin" /> : <Check size={22} />}
                    {L(`নিশ্চিত — দাম ${taka(result.price)} করুন`, `Confirm — set price ${taka(result.price)}`)}
                  </button>
                )}
                <button type="button" disabled={!result.name} onClick={() => { onFill(result); setOpen(false); }}
                  className="w-full min-h-14 rounded-2xl bg-purple-700 text-white font-extrabold text-base flex items-center justify-center gap-2 active:scale-[.98] disabled:opacity-60">
                  <Pencil size={20} /> {L("ফর্মে বসান (সেভ পরে)", "Fill form (save later)")}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
