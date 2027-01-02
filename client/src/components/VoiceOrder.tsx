"use client";
// King 2026-12-29: Bangla voice order — customer speaks, app understands,
// shows items, customer confirms, only then cart. Never auto-places order.
import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Mic, X, Loader2, Trash2, ShoppingCart, Keyboard, CircleCheck } from "lucide-react";
import { api, taka } from "@/lib/api";
import { useLang } from "@/lib/i18n";
import { addToLocalCart } from "@/components/ui";
import { parseVoiceOrder, voiceTranscriptScore, type VoiceItem } from "@/lib/voice-order";
import { warmMicrophone, pickBestTranscript, type VoiceMatch } from "@/lib/voice-fuzzy";
import { useDialog } from "@/lib/use-dialog";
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

export default function VoiceOrder() {
  const pathname = usePathname();
  const router = useRouter();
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
  const [loading, setLoading] = useState(false);
  const [transcript, setTranscript] = useState("");
  const [typed, setTyped] = useState("");
  const [items, setItems] = useState<VoiceItem[]>([]);
  const [unmatched, setUnmatched] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const [continuous, setContinuous] = useState(false);
  const [suggestions, setSuggestions] = useState<VoiceMatch[]>([]);
  const recRef = useRef<any>(null);
  const productsRef = useRef<any[] | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  // Continuous listening: final results only arrive when recognition
  // ends, so keep the live transcript + a pending-stop flag and process
  // it on stop (onend, with a timer fallback) exactly once.
  const transcriptRef = useRef("");
  const processedRef = useRef(false);
  const pendingStopRef = useRef(false);
  const sessionContinuousRef = useRef(false);
  const stopTimerRef = useRef<any>(null);

  const supported = typeof window !== "undefined" && !!((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);
  const visible = pathname === "/" || pathname === "/shop" || pathname === "/cart" || pathname === "/search";

  useEffect(() => () => { try { recRef.current?.stop(); } catch {} if (stopTimerRef.current) clearTimeout(stopTimerRef.current); }, []);
  // Shared dialog behaviour: Escape, focus trap/restore, scroll lock.
  useDialog(open, closeModal, dialogRef);

  function closeModal() {
    pendingStopRef.current = false;
    if (stopTimerRef.current) clearTimeout(stopTimerRef.current);
    try { recRef.current?.stop(); } catch {}
    setListening(false);
    setOpen(false);
  }

  function processOnStop() {
    if (processedRef.current) return;
    const text = transcriptRef.current.trim();
    if (!text) return;
    processedRef.current = true;
    understand(text);
  }
  // King 2026-12-29: mic beside camera in the search bar opens voice order
  // from any page; floating button stays on home/shop/cart/search only.
  useEffect(() => {
    const openVoice = () => setOpen(true);
    window.addEventListener("firoza-voice-order-open", openVoice);
    return () => window.removeEventListener("firoza-voice-order-open", openVoice);
  }, []);
  if (!visible && !open) return null;

  async function loadProducts(): Promise<any[]> {
    if (productsRef.current) return productsRef.current;
    // King: chocolate bolle biscuit asto — API caps limit at 60/page, so
    // voice only saw first 60 products. Load every page (164 products).
    const all: any[] = [];
    for (let page = 1; page <= 10; page++) {
      const d = await api(`/api/products?limit=60&page=${page}&sort=name`);
      all.push(...(d.data || []));
      const totalPages = d.pagination?.totalPages || d.pagination?.pages || page;
      if (page >= totalPages || !(d.data || []).length) break;
    }
    productsRef.current = all;
    return productsRef.current || [];
  }

  async function understand(text: string) {
    setTranscript(text);
    setLoading(true); setError(""); setDone(false);
    try {
      const products = await loadProducts();
      const result = parseVoiceOrder(text, products);
      setItems(result.items);
      setUnmatched(result.unmatched);
      setSuggestions(result.suggestions || []);
      if (result.items.length) speakBn(`${result.items.length}টি পণ্য বুঝেছি। ঠিক থাকলে কার্টে যোগ করুন চাপুন।`);
      else speakBn("দুঃখিত, পণ্য বুঝতে পারিনি। আবার বলুন।");
    } catch {
      setError(L("পণ্যের তালিকা আসেনি। ইন্টারনেট দেখে আবার চেষ্টা করুন।", "Could not load products. Check internet and try again."));
    } finally { setLoading(false); }
  }

  async function startListening() {
    if (listening) {
      // Tap-to-stop (continuous or not): process what was heard once
      // recognition ends and delivers its final result.
      pendingStopRef.current = true;
      try { recRef.current?.stop(); } catch {}
      setListening(false);
      if (stopTimerRef.current) clearTimeout(stopTimerRef.current);
      stopTimerRef.current = setTimeout(() => {
        if (pendingStopRef.current) { pendingStopRef.current = false; processOnStop(); }
      }, 900);
      return;
    }
    setError(""); setDone(false);
    transcriptRef.current = ""; processedRef.current = false;
    pendingStopRef.current = false; setTranscript("");
    sessionContinuousRef.current = continuous;
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) { setError(L("এই ফোন/ব্রাউজারে ভয়েস কাজ করে না। নিচে লিখে দিন।", "Voice is not supported on this phone/browser. Please type below.")); return; }
    // Noise suppression / echo cancellation / auto-gain (low-volume help)
    // where supported + clear permission prompt on tap.
    const mic = await warmMicrophone();
    if (mic === "denied") { setError(micDeniedMsg()); return; }
    try {
      const rec = new SR();
      recRef.current = rec;
      rec.lang = "bn-BD"; // Bangla + English mixed grocery speech
      rec.interimResults = true;
      rec.continuous = continuous; // only when user ticks it (clear permission)
      rec.maxAlternatives = 5; // King: one internal High (low-voice) setting, no UI option
      rec.onresult = async (e: any) => {
        let live = "";
        for (let i = 0; i < e.results.length; i++) live += e.results[i][0].transcript;
        transcriptRef.current = live;
        setTranscript(live); // live recognized words
        const last = e.results[e.results.length - 1];
        if (last.isFinal && !sessionContinuousRef.current) {
          const alts: string[] = [];
          for (let i = 0; i < last.length; i++) alts.push(last[i].transcript);
          let text = live;
          if (alts.length > 1) {
            try { const products = await loadProducts(); text = pickBestTranscript(alts, (t) => voiceTranscriptScore(t, products)); } catch {}
          }
          processedRef.current = true;
          understand(text);
        }
      };
      rec.onerror = (e: any) => {
        pendingStopRef.current = false;
        if (stopTimerRef.current) clearTimeout(stopTimerRef.current);
        setListening(false);
        setError(e?.error === "not-allowed"
          ? micDeniedMsg()
          : e?.error === "no-speech"
            ? L("শব্দ পাইনি — ফোন কাছে ধরে আবার বলুন।", "No speech heard — hold phone closer and retry.")
            : L("শুনতে পারিনি। আবার বলুন বা নিচে লিখুন।", "Could not hear. Speak again or type below."));
      };
      rec.onend = () => {
        setListening(false);
        if (pendingStopRef.current) {
          pendingStopRef.current = false;
          if (stopTimerRef.current) clearTimeout(stopTimerRef.current);
          processOnStop();
        }
      };
      setListening(true);
      rec.start();
    } catch {
      setListening(false);
      setError(L("ভয়েস শুরু হয়নি। নিচে লিখে দিন।", "Voice could not start. Please type below."));
    }
  }

  function confirmAdd() {
    if (!items.length) return;
    for (const it of items) addToLocalCart(it.product, it.quantity);
    setDone(true);
    speakBn("কার্টে যোগ হয়েছে। অর্ডার করতে কার্টে যান।");
  }

  const total = items.reduce((s, i) => s + (i.product.effectivePrice ?? i.product.price ?? 0) * i.quantity, 0);

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        aria-label={L("ভয়েসে অর্ডার করুন", "Order by voice")}
        className="fixed z-40 bottom-[5.25rem] md:bottom-5 left-3 sm:left-5 flex items-center gap-1.5 rounded-full grad text-white font-extrabold text-sm shadow-xl ring-2 ring-white px-3.5 min-h-11 active:scale-95 transition"
      >
        <Mic size={19} aria-hidden="true" />
        <span>{L("ভয়েসে অর্ডার", "Voice order")}</span>
      </button>

      {open && (
        <div ref={dialogRef} tabIndex={-1} onClick={(e) => { if (e.target === e.currentTarget) closeModal(); }} className="fixed inset-0 z-[90] bg-black/50 flex items-start justify-center overflow-hidden p-2 pt-[max(0.5rem,env(safe-area-inset-top))] pb-[max(5.5rem,env(safe-area-inset-bottom))] outline-none" role="dialog" aria-modal="true" aria-label={L("ভয়েসে অর্ডার", "Voice order")}>
          <div className="bg-white dark:bg-slate-900 w-full max-w-lg max-h-[calc(100dvh-6rem)] overflow-y-auto rounded-3xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-extrabold flex items-center gap-2"><Mic size={22} className="text-purple-700" aria-hidden="true" />{L("ভয়েসে অর্ডার করুন", "Order by voice")}</h2>
              <button data-dialog-initial onClick={closeModal} aria-label={L("বন্ধ করুন", "Close")} className="p-2 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800"><X size={22} /></button>
            </div>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              {L("মাইক চেপে বাংলায় বলুন — যেমন: “২টা ডিম, ১ কেজি চাল”। কার্টে যোগের আগে আপনি দেখে ঠিক করবেন। অর্ডার নিজে নিজে হবে না।",
                 "Tap the mic and speak Bangla — e.g. “2 ta dim, 1 kg chal”. You confirm before cart. Order is never placed automatically.")}
            </p>

            <button
              onClick={startListening}
              disabled={loading}
              className={`w-full min-h-16 rounded-2xl font-extrabold text-white text-lg flex items-center justify-center gap-3 active:scale-[.98] transition ${listening ? "bg-red-500 animate-pulse" : "grad"} disabled:opacity-60`}
            >
              {loading ? <Loader2 className="animate-spin" /> : <Mic size={28} />}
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
            <p className="text-xs text-slate-500">{L("শোরগোলে ১০০% ঠিক বোঝার গ্যারান্টি নেই — ভুল হলে নিচে ঠিক করে বা আবার বলে নিন।", "No 100% guarantee in noise — edit below or retry if wrong.")}</p>
            {!supported && (
              <p className="text-sm font-semibold text-amber-700 bg-amber-50 dark:bg-amber-950/40 rounded-xl px-3 py-2">
                {L("এই ফোন/ব্রাউজারে ভয়েস সাপোর্ট নেই। নিচে লিখে দিলেও একইভাবে বুঝবে।", "Voice is not supported on this phone/browser. Typing below works the same way.")}
              </p>
            )}
            {transcript && (
              <div className="flex gap-2">
                <input value={transcript} onChange={(e) => { transcriptRef.current = e.target.value; setTranscript(e.target.value); }} aria-label={L("শোনা কথা ঠিক করুন", "Edit heard words")}
                  className="flex-1 min-w-0 text-sm bg-slate-50 dark:bg-slate-800 rounded-xl px-3 py-2 border border-slate-200 dark:border-slate-700" />
                <button onClick={() => transcript.trim() && understand(transcript.trim())} className="rounded-xl border border-purple-300 text-purple-700 dark:text-purple-300 font-bold px-3 text-sm">{L("আবার বুঝুন", "Re-check")}</button>
              </div>
            )}
            {error && <p className="text-sm font-semibold text-red-600 bg-red-50 dark:bg-red-950/40 rounded-xl px-3 py-2">{error}</p>}

            <div className="flex gap-2">
              <input
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter" && typed.trim()) understand(typed.trim()); }}
                placeholder={L("অথবা লিখুন: 2 ta dim, 1 kg chal", "Or type: 2 ta dim, 1 kg chal")}
                className="flex-1 min-w-0 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-3 text-base"
              />
              <button onClick={() => typed.trim() && understand(typed.trim())} className="rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 font-bold px-4 flex items-center gap-1.5">
                <Keyboard size={18} /> {L("বুঝুন", "Understand")}
              </button>
            </div>

            {items.length > 0 && (
              <div className="space-y-2">
                <h3 className="font-extrabold">{L("আমি বুঝেছি:", "I understood:")}</h3>
                {items.map((it, idx) => (
                  <div key={it.product._id} className="flex items-center gap-3 rounded-2xl border border-slate-200 dark:border-slate-700 p-3">
                    <VoiceThumb product={it.product} />
                    <div className="flex-1 min-w-0">
                      <p className="font-bold">{it.product.name}{voiceGramOf(it.product) ? <span className="text-purple-700 dark:text-purple-300"> · {voiceGramOf(it.product)}</span> : null}</p>
                      {it.ambiguous && <p className="text-xs font-bold text-amber-700">{L("নিশ্চিত না — কোনটা?", "Not sure — which one?")}</p>}
                      <p className="text-sm text-slate-500">{taka(it.product.effectivePrice ?? it.product.price)} × {it.quantity} = <b>{taka((it.product.effectivePrice ?? it.product.price) * it.quantity)}</b></p>
                    </div>
                    <div className="flex items-center gap-1">
                      <button aria-label="-" className="w-9 h-9 rounded-full border font-extrabold" onClick={() => setItems(items.map((x, i) => i === idx ? { ...x, quantity: Math.max(1, x.quantity - 1) } : x))}>−</button>
                      <span className="w-7 text-center font-extrabold">{it.quantity}</span>
                      <button aria-label="+" className="w-9 h-9 rounded-full border font-extrabold" onClick={() => setItems(items.map((x, i) => i === idx ? { ...x, quantity: Math.min(999, x.quantity + 1) } : x))}>+</button>
                      <button aria-label={L("বাদ দিন", "Remove")} className="w-9 h-9 rounded-full text-red-500 flex items-center justify-center" onClick={() => setItems(items.filter((_, i) => i !== idx))}><Trash2 size={18} /></button>
                    </div>
                  </div>
                ))}
                {items.some((i) => i.ambiguous) && (
                  <div className="space-y-2">
                    {items.map((it, idx) => it.ambiguous && (
                      <div key={idx} className="space-y-2">
                        {[it.product, ...it.alternatives.map((a) => a.product)].map((prod: any) => (
                          <button key={prod._id} onClick={() => setItems(items.map((x, i) => i === idx ? { ...x, product: prod, ambiguous: false } : x))}
                            className={`w-full flex items-center gap-3 rounded-2xl p-2 text-left border active:scale-[.99] transition ${prod._id === it.product._id ? "grad text-white border-transparent" : "border-purple-300 text-purple-700 dark:text-purple-300 bg-white dark:bg-slate-900"}`}>
                            <VoiceThumb product={prod} size="w-14 h-14" />
                            <span className="flex-1 min-w-0"><span className="block font-bold">{prod.name}</span><span className="block text-sm opacity-90">{[voiceGramOf(prod), taka(prod.effectivePrice ?? prod.price)].filter(Boolean).join(" · ")}</span></span>
                          </button>
                        ))}
                      </div>
                    ))}
                  </div>
                )}
                <p className="text-right font-extrabold">{L("মোট", "Total")}: {taka(total)}</p>
                {!done ? (
                  <button onClick={confirmAdd} disabled={items.some((i) => i.ambiguous)} className="w-full min-h-14 rounded-2xl grad text-white font-extrabold text-lg flex items-center justify-center gap-2 active:scale-[.98] disabled:opacity-50">
                    <ShoppingCart size={22} /> {L("ঠিক আছে, কার্টে যোগ করুন", "Correct, add to cart")}
                  </button>
                ) : (
                  <button onClick={() => { closeModal(); router.push("/cart"); }} className="w-full min-h-14 rounded-2xl bg-green-600 text-white font-extrabold text-lg active:scale-[.98] flex items-center justify-center gap-2">
                    <CircleCheck size={22} aria-hidden="true" />{L("কার্টে যোগ হয়েছে — কার্ট দেখুন", "Added — view cart")}
                  </button>
                )}
              </div>
            )}
            {suggestions.length > 0 && items.length === 0 && (
              <div className="space-y-2">
                <p className="text-sm font-bold">{L("এগুলোর কোনোটা কি?", "Did you mean one of these?")}</p>
                <div className="space-y-2">
                  {suggestions.map((sg) => (
                    <button key={sg.product._id} onClick={() => { setItems([{ product: sg.product, quantity: 1, heard: transcript, score: sg.confidence * 3, confidence: sg.confidence, alternatives: [], ambiguous: false }]); setSuggestions([]); setUnmatched([]); }}
                      className="w-full flex items-center gap-3 rounded-2xl p-2 text-left border border-purple-300 text-purple-700 dark:text-purple-300 bg-white dark:bg-slate-900 active:scale-[.99] transition">
                      <VoiceThumb product={sg.product} size="w-14 h-14" />
                      <span className="flex-1 min-w-0"><span className="block font-bold">{sg.product.name}</span><span className="block text-sm">{[voiceGramOf(sg.product), taka(sg.product.effectivePrice ?? sg.product.price)].filter(Boolean).join(" · ")}</span></span>
                    </button>
                  ))}
                </div>
              </div>
            )}
            {unmatched.length > 0 && (
              <p className="text-sm text-amber-700 bg-amber-50 dark:bg-amber-950/40 rounded-xl px-3 py-2">
                {L("এগুলো বুঝিনি:", "Not understood:")} {unmatched.join(", ")} — {L("আবার বলুন বা শপে খুঁজুন।", "speak again or search in shop.")}
              </p>
            )}
          </div>
        </div>
      )}
    </>
  );
}
