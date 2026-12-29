"use client";
import { optimizedImage } from "@/lib/image";
// Daraz-style visual search (King): camera icon beside search bar ->
// take/upload photo -> preview/retake -> AI matches real DB products.
import Link from "next/link";
import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Camera, X, ImagePlus, Search, Loader2, Trash2, SearchX, ShoppingBag, RotateCcw, ShoppingCart, CircleCheck } from "lucide-react";
import { api, taka } from "@/lib/api";
import CodeScanner from "@/components/CodeScanner";
import { extractProductCode } from "@/lib/code-scan";
import { addToLocalCart } from "@/components/ui";
import { nativeBridge, openAppSettings, permissionStatus, requestCameraPermission } from "@/lib/push";
import { useLang } from "@/lib/i18n";
import { useDialog } from "@/lib/use-dialog";

const COLOR_NAMES: [string, number, number, number][] = [
  ["red", 200, 40, 40], ["pink", 235, 120, 170], ["orange", 240, 140, 30],
  ["yellow", 240, 210, 40], ["green", 50, 160, 70], ["blue", 50, 90, 210],
  ["purple", 130, 60, 190], ["brown", 130, 80, 45], ["black", 25, 25, 25],
  ["white", 245, 245, 245], ["gold", 205, 165, 60], ["silver", 180, 185, 190],
];
async function prepare(file: File): Promise<{ dataUrl: string; colors: string[] }> {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, 1024 / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bmp.width * scale));
  canvas.height = Math.max(1, Math.round(bmp.height * scale));
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, canvas.width, canvas.height); // transparent PNG -> white, not black JPEG
  ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  const small = document.createElement("canvas"); small.width = 24; small.height = 24;
  const sctx = small.getContext("2d")!; sctx.drawImage(bmp, 0, 0, 24, 24);
  const px = sctx.getImageData(0, 0, 24, 24).data;
  const counts = new Map<string, number>();
  for (let i = 0; i < px.length; i += 16) {
    let best = "", bd = 1e9;
    for (const [name, r, g, b] of COLOR_NAMES) {
      const d = (px[i] - r) ** 2 + (px[i + 1] - g) ** 2 + (px[i + 2] - b) ** 2;
      if (d < bd) { bd = d; best = name; }
    }
    counts.set(best, (counts?.get(best) || 0) + 1);
  }
  const colors = Array.from(counts.entries()).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([c]) => c);
  const dataUrl = canvas.toDataURL("image/jpeg", 0.82);
  bmp.close?.();
  return { dataUrl, colors };
}

export default function VisualSearchButton() {
  const { lang } = useLang();
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
  const [open, setOpen] = useState(false);
  // King correction 2026-12-29: ONE tap auto camera, no option menu.
  const [scanKey, setScanKey] = useState(0);
  const [codeProduct, setCodeProduct] = useState<any>(null);
  const [codeUnknown, setCodeUnknown] = useState("");
  const [codeBusy, setCodeBusy] = useState(false);
  const [added, setAdded] = useState(false);
  const [preview, setPreview] = useState("");
  const [colors, setColors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [results, setResults] = useState<any[] | null>(null);
  const [analysis, setAnalysis] = useState<any>(null);

  const pick = async (file?: File | null) => {
    if (!file) return;
    setError(""); setResults(null); setAnalysis(null);
    if (!/^image\/(png|jpe?g|webp)$/.test(file.type)) { setError(L("শুধু JPG/PNG/WebP ছবি দিন", "Only JPG/PNG/WebP images")); return; }
    if (file.size > 12_000_000) { setError(L("ছবি অনেক বড় (সর্বোচ্চ 12MB)", "Image too large (max 12MB)")); return; }
    try { const p = await prepare(file); setPreview(p.dataUrl); setColors(p.colors); }
    catch { setError(L("ছবি পড়া যায়নি, অন্য ছবি দিন", "Could not read image, try another")); }
  };
  const search = async () => {
    if (!preview || busy) return;
    setBusy(true); setError("");
    try {
      const r = await api("/api/products/visual-search", { method: "POST", body: JSON.stringify({ image: preview, colors }) });
      setResults(r.data || []); setAnalysis(r.analysis || null);
    } catch (e: any) { setError(e?.message || L("খোঁজা যায়নি, আবার চেষ্টা করুন", "Search failed, try again")); }
    finally { setBusy(false); }
  };
  const reset = () => { setPreview(""); setResults(null); setAnalysis(null); setError(""); };
  const onCode = async (raw: string) => {
    const code = extractProductCode(raw);
    setCodeProduct(null); setCodeUnknown(""); setAdded(false); setError("");
    if (!code) { setCodeUnknown(raw); return; }
    setCodeBusy(true);
    try {
      const r = await api(`/api/products/code/${encodeURIComponent(code)}`);
      if (r?.data) setCodeProduct(r.data); else setCodeUnknown(code);
    } catch { setCodeUnknown(code); }
    finally { setCodeBusy(false); }
  };
  // Modal lives in a portal: inside the sticky header its stacking context
  // sat UNDER the mobile bottom nav, covering the sheet's bottom buttons.
  const dialogRef = useRef<HTMLDivElement>(null);
  useDialog(open, () => setOpen(false), dialogRef);

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-label={L("ছবি দিয়ে খুঁজুন", "Search by image")}
        title={L("ছবি দিয়ে খুঁজুন", "Search by image")}
        className="min-h-10 min-w-10 px-2.5 sm:px-3 text-purple-700 hover:bg-purple-50 shrink-0 grid place-items-center rounded-full">
        <Camera size={20} />
      </button>
      {open && typeof document !== "undefined" && createPortal(
        <div ref={dialogRef} className="fixed inset-0 z-[110] bg-black/60 flex items-end sm:items-center justify-center p-0 sm:p-4" role="dialog" aria-modal="true" aria-label={L("ক্যামেরা দিয়ে খুঁজুন — ছবি, বারকোড, QR", "Camera search — photo, barcode, QR")}
          onClick={(e) => { if (e.target === e.currentTarget) setOpen(false); }}>
          <div className="bg-white w-full sm:max-w-2xl max-h-[92dvh] overflow-y-auto rounded-t-3xl sm:rounded-3xl p-4 sm:p-6">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-lg sm:text-xl font-black flex items-center gap-2"><Camera size={21} className="text-purple-700" aria-hidden="true" />{L("ক্যামেরা দিয়ে খুঁজুন — ছবি, বারকোড, QR", "Camera search — photo, barcode, QR")}</h2>
              <button type="button" data-dialog-initial onClick={() => setOpen(false)} aria-label={L("বন্ধ করুন", "Close")} className="grid h-10 w-10 shrink-0 place-items-center rounded-full hover:bg-purple-50"><X aria-hidden="true" /></button>
            </div>
            {!preview ? (
              <div>
                <CodeScanner key={scanKey} lang={lang} onCode={onCode} onCapture={(f) => pick(f)} />
                {codeBusy && <p className="mt-3 font-bold text-purple-700 inline-flex items-center gap-2"><Loader2 size={17} className="animate-spin" />{L("পণ্য খুঁজছি…", "Finding product…")}</p>}
                {codeProduct && (
                  <div className="mt-4 border-2 border-purple-200 rounded-2xl p-3 flex gap-3 items-center">
                    {codeProduct.images?.[0]
                      ? <img decoding="async" src={optimizedImage(codeProduct.images[0], 240)} alt={codeProduct.name} className="w-20 h-20 rounded-xl object-cover bg-purple-50 shrink-0" />
                      : <div className="w-20 h-20 rounded-xl bg-purple-50 grid place-items-center text-purple-300 shrink-0"><ShoppingBag size={30} aria-hidden="true" /></div>}
                    <div className="min-w-0 flex-1">
                      <div className="font-bold leading-snug line-clamp-2 break-words">{codeProduct.name}</div>
                      <div className="font-black text-purple-700">{taka(codeProduct.effectivePrice ?? codeProduct.price)}</div>
                      <div className="flex flex-wrap gap-2 mt-2">
                        <Link href={`/product/${codeProduct.slug || codeProduct._id}`} onClick={() => setOpen(false)}
                          className="grad text-white rounded-full px-4 min-h-11 font-black inline-flex items-center">{L("পণ্য দেখুন", "View product")}</Link>
                        <button type="button" disabled={added || !(codeProduct.availableStock > 0)}
                          onClick={() => { addToLocalCart(codeProduct, 1); setAdded(true); }}
                          className="border-2 border-purple-300 text-purple-700 rounded-full px-4 min-h-11 font-bold inline-flex items-center gap-1.5 disabled:opacity-60">
                          {added ? <CircleCheck size={16} aria-hidden="true" /> : <ShoppingCart size={16} aria-hidden="true" />}
                          {added ? L("কার্টে যোগ হয়েছে", "Added to cart")
                            : codeProduct.availableStock > 0 ? L("কার্টে যোগ করুন", "Add to cart") : L("মজুদ শেষ", "Out of stock")}
                        </button>
                      </div>
                    </div>
                  </div>
                )}
                {codeUnknown && !codeBusy && (
                  <div className="mt-4 text-center py-4" role="alert">
                    <div className="grid place-items-center text-purple-300"><SearchX size={44} strokeWidth={1.4} aria-hidden="true" /></div>
                    <p className="font-bold mt-2">{L("এই কোডের পণ্য আমাদের দোকানে পাওয়া যায়নি", "No product with this code in our shop")}</p>
                    <p className="text-sm text-slate-500 break-all">{codeUnknown}</p>
                    <button type="button" onClick={() => { setCodeUnknown(""); setScanKey(k => k + 1); }}
                      className="mt-3 grad text-white rounded-full px-5 min-h-11 font-black inline-flex items-center gap-2">
                      <Camera size={17} aria-hidden="true" />{L("আবার স্ক্যান / ছবি তুলুন", "Scan again / take photo")}
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="mt-4">
                <img decoding="async" src={preview} alt={L("আপনার ছবি", "Your photo")} className="w-full max-h-64 object-contain rounded-2xl bg-purple-50" />
                <div className="flex flex-wrap gap-2 mt-3">
                  <button onClick={search} disabled={busy} className="grad text-white rounded-full px-5 min-h-11 font-black inline-flex items-center gap-2 disabled:opacity-60">
                    {busy ? <Loader2 size={18} className="animate-spin" /> : <Search size={18} />}
                    {busy ? L("AI খুঁজছে…", "AI searching…") : L("ছবি দিয়ে খুঁজুন", "Search by image")}
                  </button>
                  <button onClick={() => { reset(); setScanKey(k => k + 1); }} className="border-2 border-purple-300 text-purple-700 rounded-full px-4 min-h-11 font-bold inline-flex items-center gap-1.5"><RotateCcw size={15} aria-hidden="true" />{L("আবার তুলুন", "Retake")}</button>
                  <button onClick={reset} className="border-2 border-red-200 text-red-600 rounded-full px-4 min-h-11 font-bold inline-flex items-center gap-1"><Trash2 size={16} />{L("মুছুন", "Remove")}</button>
                </div>
              </div>
            )}
            {error && <p className="mt-3 text-red-600 font-semibold" role="alert">{error}</p>}
            {!!nativeBridge() && permissionStatus().camera !== true && (
              <p className="mt-3 text-sm font-bold text-red-700 bg-red-50 rounded-2xl p-3 flex flex-wrap items-center gap-2">
                {L("ক্যামেরার অনুমতি বন্ধ থাকলে Settings থেকে Camera চালু করুন, অথবা গ্যালারি থেকে ছবি আপলোড করুন।",
                   "If camera access is off, turn on Camera in Settings, or upload a photo from gallery.")}
                <button type="button" onClick={openAppSettings} className="border-2 border-red-200 bg-white text-red-700 font-black rounded-full px-4 min-h-11">{L("Settings খুলুন", "Open Settings")}</button>
              </p>
            )}
            {analysis?.productType && (
              <p className="mt-4 text-sm text-slate-600">{L("AI বুঝেছে", "AI detected")}: <b className="capitalize">{analysis.brand ? `${analysis.brand} ` : ""}{analysis.productType}</b>
                {analysis.colors?.length ? ` • ${analysis.colors.join(", ")}` : ""}</p>
            )}
            {results !== null && (results.length === 0 ? (
              <div className="mt-6 text-center py-8">
                <div className="grid place-items-center text-purple-300"><SearchX size={52} strokeWidth={1.4} aria-hidden="true" /></div>
                <p className="font-bold mt-2">{L("মিল পাওয়া যায়নি", "No matching product found")}</p>
                <p className="text-sm text-slate-500">{L("পরিষ্কার ছবি দিয়ে আবার চেষ্টা করুন, বা নাম লিখে খুঁজুন।", "Try a clearer photo, or search by name.")}</p>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mt-4">
                {results.map((p) => (
                  <Link key={p._id} href={`/product/${p.slug || p._id}`} onClick={() => setOpen(false)}
                    className="border rounded-2xl overflow-hidden hover:shadow-lg transition min-w-0">
                    <div className="relative aspect-[4/3] bg-purple-50">
                      {p.images?.[0] ? <img decoding="async" src={optimizedImage(p.images[0], 480)} alt={p.name} className="absolute inset-0 w-full h-full object-cover" loading="lazy" />
                        : <div className="absolute inset-0 grid place-items-center text-purple-300"><ShoppingBag size={40} strokeWidth={1.4} aria-hidden="true" /></div>}
                      <span className="absolute top-1.5 left-1.5 grad text-white text-[11px] font-black px-2 py-0.5 rounded-full">{p.similarity}% {L("মিল", "match")}</span>
                    </div>
                    <div className="p-2.5">
                      <div className="font-semibold text-sm leading-snug line-clamp-2 break-words">{p.name}</div>
                      <div className="font-black text-purple-700">{taka(p.effectivePrice ?? p.price)}
                        {p.discountPercent > 0 && <span className="text-xs text-slate-400 line-through ml-1.5">{taka(p.price)}</span>}</div>
                    </div>
                  </Link>
                ))}
              </div>
            ))}
          </div>
        </div>,
        document.body
      )}
    </>
  );
}
