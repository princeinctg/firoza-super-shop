"use client";
// King 2026-12-29: Admin/Operator search-bar smart camera. ONE camera:
// barcode/QR auto-scan OR photo capture/upload visual match -> matched
// product(s) with image/name/gm/price/stock -> quick gm/price/stock edit
// with confirm save. Ambiguous photo matches must be chosen by staff;
// unknown code/photo offers Add Product. Operator scope preserved:
// cost price is never shown or sent.
import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Camera, X, Loader2, SearchX, ShoppingBag, Save, Plus, Pencil, RotateCcw } from "lucide-react";
import CodeScanner from "@/components/CodeScanner";
import { api, taka } from "@/lib/api";
import { optimizedImage } from "@/lib/image";
import { extractProductCode, quickEditPayload, isAmbiguous } from "@/lib/staff-camera";

const listOf = (d: any): any[] => (Array.isArray(d?.data) ? d.data : Array.isArray(d) ? d : []);
const imgOf = (p: any): string =>
  (Array.isArray(p?.images) ? p.images[0] : p?.image) || "";

async function prepare(file: File): Promise<{ dataUrl: string; colors: string[] }> {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, 1024 / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bmp.width * scale));
  canvas.height = Math.max(1, Math.round(bmp.height * scale));
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  const small = document.createElement("canvas"); small.width = 24; small.height = 24;
  const sctx = small.getContext("2d")!; sctx.drawImage(bmp, 0, 0, 24, 24);
  const px = sctx.getImageData(0, 0, 24, 24).data;
  const NAMES: [string, number, number, number][] = [
    ["red", 200, 40, 40], ["pink", 235, 120, 170], ["orange", 240, 140, 30],
    ["yellow", 240, 210, 40], ["green", 50, 160, 70], ["blue", 50, 90, 210],
    ["purple", 130, 60, 190], ["brown", 130, 80, 45], ["black", 25, 25, 25],
    ["white", 245, 245, 245], ["gold", 205, 165, 60], ["silver", 180, 185, 190],
  ];
  const counts = new Map<string, number>();
  for (let i = 0; i < px.length; i += 16) {
    let best = "", bd = 1e9;
    for (const [name, r, g, b] of NAMES) {
      const d = (px[i] - r) ** 2 + (px[i + 1] - g) ** 2 + (px[i + 2] - b) ** 2;
      if (d < bd) { bd = d; best = name; }
    }
    counts.set(best, (counts.get(best) || 0) + 1);
  }
  const colors = Array.from(counts.entries()).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([c]) => c);
  const dataUrl = canvas.toDataURL("image/jpeg", 0.82);
  bmp.close?.();
  return { dataUrl, colors };
}

export default function SmartCameraSearch({ lang = "bn", onSaved, onAddProduct, onEditFull }: {
  lang?: string;
  onSaved?: () => void;
  onAddProduct?: (seed: { barcode?: string; image?: string }) => void;
  onEditFull?: (product: any) => void;
}) {
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
  const [open, setOpen] = useState(false);
  const [scanKey, setScanKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [unknown, setUnknown] = useState<{ code?: string; image?: string } | null>(null);
  const [results, setResults] = useState<any[] | null>(null);
  const [selected, setSelected] = useState<any>(null);
  const [gm, setGm] = useState("");
  const [price, setPrice] = useState("");
  const [stock, setStock] = useState("");
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState("");
  const dialogRef = useRef<HTMLDivElement>(null);

  const reset = () => {
    setError(""); setUnknown(null); setResults(null); setSelected(null); setSavedMsg("");
  };
  const close = () => { setOpen(false); reset(); };

  // Staff fields (physicalStock etc.) come from the admin list; the public
  // code/visual endpoints hide them. Also finds inactive products.
  const enrich = async (p: any): Promise<any> => {
    try {
      const d = await api("/api/admin/products?search=" + encodeURIComponent(p.name || ""));
      const found = listOf(d).find((x: any) => String(x._id) === String(p._id));
      if (found) return { ...p, ...found };
    } catch {}
    return p;
  };
  const select = async (p: any) => {
    setBusy(true); setError(""); setSavedMsg("");
    const full = await enrich(p);
    setSelected(full);
    setGm(full.packageSize || "");
    setPrice(full.price != null ? String(full.price) : "");
    setStock(full.physicalStock != null ? String(full.physicalStock)
      : full.availableStock != null ? String(full.availableStock) : "");
    setBusy(false);
  };

  const onCode = async (raw: string) => {
    const code = extractProductCode(raw);
    reset();
    if (!code) { setUnknown({ code: raw }); return; }
    setBusy(true);
    try {
      let p: any = null;
      try { p = (await api(`/api/products/code/${encodeURIComponent(code)}`))?.data || null; } catch {}
      if (!p) { // inactive product or barcode only in staff list
        const d = await api("/api/admin/products?search=" + encodeURIComponent(code)).catch(() => null);
        p = listOf(d).find((x: any) =>
          [x.barcode, x.sku, x.slug, String(x._id)].some(v => v && String(v).replace(/[\s-]+/g, "") === code)) || null;
      }
      if (p) await select(p); else setUnknown({ code });
    } catch { setUnknown({ code }); }
    finally { setBusy(false); }
  };

  const onCapture = async (file: File) => {
    reset();
    if (!/^image\/(png|jpe?g|webp)$/.test(file.type)) {
      setError(L("শুধু JPG/PNG/WebP ছবি দিন", "Only JPG/PNG/WebP images")); return;
    }
    if (file.size > 12_000_000) { setError(L("ছবি অনেক বড় (সর্বোচ্চ 12MB)", "Image too large (max 12MB)")); return; }
    setBusy(true);
    try {
      const prep = await prepare(file);
      const r = await api("/api/products/visual-search", {
        method: "POST", body: JSON.stringify({ image: prep.dataUrl, colors: prep.colors }),
      });
      const list = r.data || [];
      if (!list.length) setUnknown({ image: prep.dataUrl });
      else if (list.length === 1 && !isAmbiguous(list)) { setResults(list); await select(list[0]); }
      else setResults(list); // staff chooses — never auto-pick a close match
    } catch (e: any) {
      setError(e?.message || L("ছবি পড়া যায়নি, আবার চেষ্টা করুন", "Could not read the photo, try again"));
    } finally { setBusy(false); }
  };

  const save = async () => {
    if (!selected || saving) return;
    const { payload, error: err } = quickEditPayload(selected, { packageSize: gm, price, physicalStock: stock });
    if (err || !payload) {
      setError(err === "price" ? L("সঠিক দাম দিন", "Enter a valid price")
        : err === "stock" ? L("সঠিক মজুদ দিন (পূর্ণ সংখ্যা)", "Enter valid stock (whole number)")
        : L("সঠিক gm দিন", "Enter a valid gm"));
      return;
    }
    setSaving(true); setError("");
    try {
      const r = await api(`/api/admin/products/${selected._id}`, {
        method: "PATCH", body: JSON.stringify(payload),
      });
      const updated = r?.data || { ...selected, ...payload };
      setSelected({ ...selected, ...updated });
      setSavedMsg(L(`✅ সেভ হয়েছে: ${updated.name || selected.name} — ${taka(updated.price ?? payload.price)}`,
                    `✅ Saved: ${updated.name || selected.name} — ${taka(updated.price ?? payload.price)}`));
      onSaved?.();
    } catch (e: any) {
      setError(e?.message || L("সেভ হয়নি, আবার চেষ্টা করুন", "Save failed, try again"));
    } finally { setSaving(false); }
  };

  const field = "border-2 border-purple-200 rounded-xl px-3 min-h-11 w-full min-w-0 outline-none focus:border-purple-500 bg-white";
  const fieldLabel = "block text-xs font-bold text-slate-500 mb-1";

  return (
    <>
      <button type="button" onClick={() => { reset(); setScanKey(k => k + 1); setOpen(true); }}
        aria-label={L("ক্যামেরা দিয়ে পণ্য খুঁজুন — ছবি, বারকোড, QR", "Camera product search — photo, barcode, QR")}
        title={L("ক্যামেরা দিয়ে পণ্য খুঁজুন — ছবি, বারকোড, QR", "Camera product search — photo, barcode, QR")}
        className="grad text-white rounded-xl min-h-[44px] min-w-[44px] px-3 grid place-items-center shrink-0">
        <Camera size={20} aria-hidden="true" />
      </button>
      {open && typeof document !== "undefined" && createPortal(
        <div ref={dialogRef} className="fixed inset-0 z-[110] bg-black/60 flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog" aria-modal="true"
          aria-label={L("ক্যামেরা দিয়ে পণ্য খুঁজুন — ছবি, বারকোড, QR", "Camera product search — photo, barcode, QR")}
          onClick={(e) => { if (e.target === e.currentTarget) close(); }}>
          <div className="bg-white w-full sm:max-w-2xl max-h-[92dvh] overflow-y-auto rounded-t-3xl sm:rounded-3xl p-4 sm:p-6">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-lg sm:text-xl font-black flex items-center gap-2">
                <Camera size={21} className="text-purple-700" aria-hidden="true" />
                {L("ক্যামেরা দিয়ে পণ্য খুঁজুন — ছবি, বারকোড, QR", "Camera product search — photo, barcode, QR")}
              </h2>
              <button type="button" onClick={close} aria-label={L("বন্ধ করুন", "Close")}
                className="grid h-10 w-10 shrink-0 place-items-center rounded-full hover:bg-purple-50">
                <X aria-hidden="true" />
              </button>
            </div>

            {!selected && !results && !unknown && (
              <CodeScanner key={scanKey} lang={lang} onCode={onCode} onCapture={onCapture} />
            )}
            {busy && (
              <p className="mt-3 font-bold text-purple-700 inline-flex items-center gap-2">
                <Loader2 size={17} className="animate-spin" />{L("পণ্য খুঁজছি…", "Finding product…")}
              </p>
            )}
            {error && <p className="mt-3 text-red-600 font-semibold" role="alert">{error}</p>}

            {unknown && !busy && (
              <div className="mt-4 text-center py-4" role="alert">
                <div className="grid place-items-center text-purple-300"><SearchX size={44} strokeWidth={1.4} aria-hidden="true" /></div>
                <p className="font-bold mt-2">{L("এই পণ্য দোকানে পাওয়া যায়নি", "This product was not found in the shop")}</p>
                {unknown.code && <p className="text-sm text-slate-500 break-all">{unknown.code}</p>}
                <div className="flex flex-wrap justify-center gap-2 mt-3">
                  <button type="button" onClick={() => { reset(); setScanKey(k => k + 1); }}
                    className="grad text-white rounded-full px-5 min-h-11 font-black inline-flex items-center gap-2">
                    <RotateCcw size={16} aria-hidden="true" />{L("আবার স্ক্যান / ছবি তুলুন", "Scan again / take photo")}
                  </button>
                  {onAddProduct && (
                    <button type="button"
                      onClick={() => { const seed = { barcode: unknown.code, image: unknown.image }; close(); onAddProduct(seed); }}
                      className="border-2 border-purple-300 text-purple-700 rounded-full px-5 min-h-11 font-black inline-flex items-center gap-1.5">
                      <Plus size={16} aria-hidden="true" />{L("নতুন পণ্য যোগ করুন", "Add new product")}
                    </button>
                  )}
                </div>
              </div>
            )}

            {results && results.length > 0 && !selected && (
              <div className="mt-4">
                <p className="font-black">{isAmbiguous(results)
                  ? L("কাছাকাছি কয়েকটা পণ্য মিলেছে — কোনটা ঠিক, বেছে নিন", "A few close matches — choose the right product")
                  : L("মিল পাওয়া পণ্য — বেছে নিন", "Matching products — choose one")}</p>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mt-3">
                  {results.map((p) => (
                    <button key={p._id} type="button" onClick={() => select(p)}
                      className="border-2 border-purple-100 rounded-2xl overflow-hidden text-left hover:border-purple-400 min-w-0 bg-white">
                      <span className="relative block aspect-[4/3] bg-purple-50">
                        {imgOf(p)
                          ? <img decoding="async" src={optimizedImage(imgOf(p), 480)} alt={p.name} className="absolute inset-0 w-full h-full object-cover" loading="lazy" />
                          : <span className="absolute inset-0 grid place-items-center text-purple-300"><ShoppingBag size={40} strokeWidth={1.4} aria-hidden="true" /></span>}
                        {p.similarity != null && (
                          <span className="absolute top-1.5 left-1.5 grad text-white text-[11px] font-black px-2 py-0.5 rounded-full">
                            {p.similarity}% {L("মিল", "match")}
                          </span>
                        )}
                      </span>
                      <span className="block p-2.5">
                        <span className="block font-semibold text-sm leading-snug line-clamp-2 break-words">{p.name}</span>
                        <span className="block text-xs text-slate-500">{[p.packageSize, p.brand?.name].filter(Boolean).join(" • ")}</span>
                        <span className="block font-black text-purple-700">{taka(p.effectivePrice ?? p.price)}
                          <span className="text-xs text-slate-500 font-bold ml-2">{L("মজুদ", "Stock")}: {p.availableStock ?? "—"}</span>
                        </span>
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {selected && (
              <div className="mt-4 border-2 border-purple-200 rounded-3xl p-3 sm:p-4">
                <div className="flex gap-3 items-start">
                  {imgOf(selected)
                    ? <img decoding="async" src={optimizedImage(imgOf(selected), 240)} alt={selected.name} className="w-20 h-20 rounded-2xl object-cover bg-purple-50 shrink-0" />
                    : <div className="w-20 h-20 rounded-2xl bg-purple-50 grid place-items-center text-purple-300 shrink-0"><ShoppingBag size={30} aria-hidden="true" /></div>}
                  <div className="min-w-0 flex-1">
                    <div className="font-black leading-snug break-words">{selected.name}</div>
                    <div className="text-sm text-slate-500 break-words">
                      {[selected.packageSize, selected.brand?.name, selected.category?.name, selected.barcode].filter(Boolean).join(" • ")}
                    </div>
                    <div className="font-black text-purple-700">{taka(selected.effectivePrice ?? selected.price)}
                      <span className="text-sm text-slate-500 font-bold ml-2">
                        {L("মজুদ", "Stock")}: {selected.availableStock ?? selected.physicalStock ?? "—"}
                      </span>
                      {selected.isActive === false && (
                        <span className="ml-2 text-xs font-black text-red-600">{L("বন্ধ আছে", "Inactive")}</span>
                      )}
                    </div>
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-2 mt-4">
                  <div>
                    <label className={fieldLabel} htmlFor="smart-gm">{L("gm / প্যাকেজের আকার", "gm / Package size")}</label>
                    <input id="smart-gm" value={gm} onChange={e => setGm(e.target.value)}
                      placeholder="40gm" className={field} />
                  </div>
                  <div>
                    <label className={fieldLabel} htmlFor="smart-price">{L("দাম (৳)", "Price (৳)")}</label>
                    <input id="smart-price" value={price} onChange={e => setPrice(e.target.value)}
                      inputMode="decimal" placeholder="60" className={field} />
                  </div>
                  <div>
                    <label className={fieldLabel} htmlFor="smart-stock">{L("মজুদ", "Stock")}</label>
                    <input id="smart-stock" value={stock} onChange={e => setStock(e.target.value)}
                      inputMode="numeric" placeholder="20" className={field} />
                  </div>
                </div>
                {savedMsg && <p className="mt-3 bg-green-50 text-green-800 rounded-xl p-3 text-sm font-bold" role="status">{savedMsg}</p>}
                <div className="flex flex-wrap gap-2 mt-4">
                  <button type="button" onClick={save} disabled={saving}
                    className="grad text-white rounded-full px-6 min-h-11 font-black inline-flex items-center gap-2 disabled:opacity-60">
                    {saving ? <Loader2 size={17} className="animate-spin" /> : <Save size={17} aria-hidden="true" />}
                    {saving ? L("সেভ হচ্ছে…", "Saving…") : L("নিশ্চিত — সেভ করুন", "Confirm — Save")}
                  </button>
                  {onEditFull && (
                    <button type="button" onClick={() => { const p = selected; close(); onEditFull(p); }}
                      className="border-2 border-purple-300 text-purple-700 rounded-full px-5 min-h-11 font-black inline-flex items-center gap-1.5">
                      <Pencil size={15} aria-hidden="true" />{L("সব এডিট", "Edit all")}
                    </button>
                  )}
                  <button type="button" onClick={() => { reset(); setScanKey(k => k + 1); }}
                    className="border-2 border-purple-200 text-purple-700 rounded-full px-5 min-h-11 font-bold inline-flex items-center gap-1.5">
                    <RotateCcw size={15} aria-hidden="true" />{L("আরেকটা খুঁজুন", "Find another")}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>,
        document.body
      )}
    </>
  );
}
