"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Pencil, X, Upload, ImagePlus, Star, Camera,
  CircleCheck, Flame, Globe, LucideIcon, Package, PackageMinus, PackagePlus, Plus, Power, Save, Trophy, Zap,
} from "lucide-react";
import { Reveal } from "@/components/Shell";
import { api, taka, isOperator, timeoutSignal } from "@/lib/api";
import { useLang, type TFunc, type TKey } from "@/lib/i18n";
import { optimizedImage, compressUpload, upscaleWhite } from "@/lib/image";

interface FormState {
  name: string; category: string; brand: string;
  price: string; discountPrice: string; purchasePrice: string;
  physicalStock: string; lowStockThreshold: string;
  packageSize: string; unit: string; sku: string; barcode: string;
  description: string; tags: string;
  isImported: boolean; isFlashSale: boolean; isBestSeller: boolean; isActive: boolean;
  images: string[];
}
const EMPTY: FormState = {
  name: "", category: "", brand: "", price: "", discountPrice: "", purchasePrice: "",
  physicalStock: "10", lowStockThreshold: "5", packageSize: "", unit: "pcs",
  sku: "", barcode: "", description: "", tags: "",
  isImported: false, isFlashSale: false, isBestSeller: false, isActive: true, images: [],
};

const idOf = (v: any): string =>
  !v ? "" : typeof v === "object" ? String(v._id || v.id || "") : String(v);
const imageUrls = (v: any): string[] =>
  (Array.isArray(v) ? v : v ? [v] : [])
    .map((x: any) => (typeof x === "string" ? x : x?.url || x?.src || ""))
    .filter(Boolean);
const listOf = (d: any): any[] =>
  Array.isArray(d?.data) ? d.data : Array.isArray(d) ? d : [];


export default function AdminProducts() {
  const { t, lang } = useLang();
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [cats, setCats] = useState<any[]>([]);
  const [brands, setBrands] = useState<any[]>([]);
  const [search, setSearch] = useState("");
  const [msg, setMsg] = useState("");
  const [form, setForm] = useState<FormState>(EMPTY);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [imageUrl, setImageUrl] = useState("");
  const [upload, setUpload] = useState<{ done: number; total: number; name: string } | null>(null);
  const [uploadError, setUploadError] = useState("");
  const [uploadOk, setUploadOk] = useState("");
  const [pendingPreviews, setPendingPreviews] = useState<{ name: string; url: string }[]>([]);
  // King 2026-12-24 "AI Camera": photo -> auto white bg + high scale preview,
  // staff chooses processed / original / retake before MongoDB save.
  const [aiPhoto, setAiPhoto] = useState<{ name: string; original: string; processed: string; error: string; busy: boolean; details: any } | null>(null);
  const photoQueue = useRef<File[]>([]);
  const formRef = useRef<HTMLFormElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const loadSeq = useRef(0);
  const load = useCallback(() => {
    const seq = ++loadSeq.current;
    setLoading(true);
    api("/api/admin/products?search=" + encodeURIComponent(search))
      .then(d => { if (seq === loadSeq.current) setItems(listOf(d)); })
      .catch(e => { if (seq === loadSeq.current) setMsg(e.message); })
      .finally(() => { if (seq === loadSeq.current) setLoading(false); });
  }, [search]);

  useEffect(() => {
    api("/api/categories")
      .then(d => listOf(d))
      .catch(() => api("/api/admin/categories").then(listOf).catch(() => []))
      .then(list => {
        setCats(list);
        if (list[0]) setForm(f => (f.category ? f : { ...f, category: idOf(list[0]) }));
      });
    api("/api/brands")
      .then(d => listOf(d))
      .catch(() => api("/api/admin/brands").then(listOf).catch(() => []))
      .then(setBrands);
  }, []);

  useEffect(() => {
    const t = setTimeout(load, 120);
    return () => clearTimeout(t);
  }, [load]);

  // Deep link from global search: /products?edit=<id>&search=<name>
  const deepLinkDone = useRef(false);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const q = params.get("search");
    if (q) setSearch(q);
    if (params.get("new")) setTimeout(() => {
      formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      formRef.current?.querySelector<HTMLInputElement>("input")?.focus();
    }, 350);
  }, []);
  useEffect(() => {
    if (deepLinkDone.current || !items.length) return;
    const editId = new URLSearchParams(window.location.search).get("edit");
    if (!editId) { deepLinkDone.current = true; return; }
    // One attempt only: if it is not in the first list, do not hijack a
    // later manual search by suddenly opening the editor.
    deepLinkDone.current = true;
    const found = items.find((x: any) => String(x._id) === editId);
    if (found) startEdit(found);
  }, [items]);

  const set = (patch: Partial<FormState>) => setForm(f => ({ ...f, ...patch }));

  function startEdit(p: any) {
    setEditingId(p._id);
    setMsg("");
    setUploadError("");
    setUploadOk("");
    setForm({
      name: p.name || "",
      category: idOf(p.category),
      brand: idOf(p.brand) || (typeof p.brand === "string" ? p.brand : ""),
      price: p.price != null ? String(p.price) : "",
      discountPrice: p.discountPrice != null ? String(p.discountPrice) : "",
      purchasePrice: p.purchasePrice != null ? String(p.purchasePrice) : "",
      physicalStock: p.physicalStock != null ? String(p.physicalStock) : "0",
      lowStockThreshold: p.lowStockThreshold != null ? String(p.lowStockThreshold) : "5",
      packageSize: p.packageSize || "",
      unit: p.unit || "pcs",
      sku: p.sku || "",
      barcode: p.barcode || "",
      description: p.description || "",
      tags: Array.isArray(p.tags) ? p.tags.join(", ") : p.tags || "",
      isImported: !!p.isImported,
      isFlashSale: !!p.isFlashSale,
      isBestSeller: !!p.isBestSeller,
      isActive: p.isActive !== false,
      images: imageUrls(p.images?.length ? p.images : p.image),
    });
    formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function cancelEdit() {
    setEditingId(null);
    setForm({ ...EMPTY, category: cats[0] ? idOf(cats[0]) : "" });
    setImageUrl("");
    setUploadError("");
    setUploadOk("");
  }

  async function save(e: any) {
    e.preventDefault();
    const price = Number(form.price);
    const discountPrice = form.discountPrice === "" ? null : Number(form.discountPrice);
    if (!form.name.trim()) return setMsg(t("products.errName"));
    if (!form.category) return setMsg(t("products.errCategory"));
    if (!(price > 0)) return setMsg(t("products.errPrice"));
    if (discountPrice != null && (!(discountPrice > 0) || discountPrice >= price))
      return setMsg(t("products.errDiscount"));
    const stockN = Number(form.physicalStock), thresholdN = Number(form.lowStockThreshold);
    if (!Number.isInteger(stockN) || stockN < 0)
      return setMsg(L("মজুদ ০ বা তার বেশি পূর্ণ সংখ্যা হতে হবে", "Stock must be a whole number, 0 or more"));
    if (!Number.isInteger(thresholdN) || thresholdN < 0)
      return setMsg(L("কম-মজুদ সতর্কতা ০ বা তার বেশি পূর্ণ সংখ্যা হতে হবে", "Low-stock threshold must be a whole number, 0 or more"));
    if (form.purchasePrice !== "" && !(Number(form.purchasePrice) >= 0))
      return setMsg(L("ক্রয়মূল্য ০ বা তার বেশি হতে হবে", "Purchase price must be 0 or more"));

    // King rule: product pic is MUST — no save without at least one image.
    if (upload) return setMsg(L("ছবি upload হচ্ছে — শেষ হলে Save চাপো", "Image is uploading — press Save when it finishes"));
    if (!form.images.some(x => x.trim()))
      return setMsg(L("ছবি must — অন্তত ১টা product pic দাও, তারপর Save হবে", "Product picture is required — add at least 1 image, then Save"));
    const payload: any = {
      name: form.name.trim(),
      category: form.category,
      price,
      discountPrice: editingId ? discountPrice : discountPrice ?? undefined,
      ...(isOperator() ? {} : { purchasePrice: form.purchasePrice === "" ? (editingId ? null : undefined) : Number(form.purchasePrice) }),
      physicalStock: stockN,
      lowStockThreshold: thresholdN,
      packageSize: form.packageSize.trim(),
      unit: form.unit.trim() || "pcs",
      description: form.description.trim(),
      tags: form.tags.split(",").map(t => t.trim()).filter(Boolean),
      isImported: form.isImported,
      isFlashSale: form.isFlashSale,
      isBestSeller: form.isBestSeller,
      isActive: form.isActive,
      images: form.images,
    };
    // Only send brand/sku/barcode when set — empty strings can clash with
    // unique indexes / ObjectId casting on the server.
    if (form.brand) payload.brand = form.brand;
    else if (editingId) payload.brand = null;
    if (form.sku.trim()) payload.sku = form.sku.trim();
    if (form.barcode.trim()) payload.barcode = form.barcode.trim();

    setSaving(true);
    try {
      if (editingId) {
        await api(`/api/admin/products/${editingId}`, { method: "PATCH", body: JSON.stringify(payload) });
        setMsg(t("products.updated", { name: payload.name }));
        cancelEdit();
      } else {
        await api("/api/admin/products", { method: "POST", body: JSON.stringify(payload) });
        setMsg(t("products.added", { name: payload.name }));
        setForm({ ...EMPTY, category: form.category });
        setImageUrl("");
      }
      load();
    } catch (err: any) {
      setMsg(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function uploadChosen(name: string, dataUrl: string) {
    const d = await api("/api/admin/upload/image", { method: "POST", body: JSON.stringify({ dataUrl }) });
    const url = d?.url || d?.data?.url || (typeof d?.data === "string" ? d.data : "") || d?.imageUrl;
    if (!url) throw new Error(t("products.errNoImageUrl"));
    setForm(f => ({ ...f, images: [...f.images, url] }));
    setUploadOk(L(`\u2705 ${name} upload \u09b9\u09df\u09c7\u099b\u09c7 \u2014 \u098f\u0996\u09a8 Save/Update \u099a\u09be\u09aa\u09cb`, `\u2705 ${name} uploaded \u2014 now press Save/Update`));
  }
  async function processNextPhoto() {
    const file = photoQueue.current.shift();
    if (!file) { setAiPhoto(null); setUpload(null); return; }
    setUpload({ done: 0, total: 1, name: file.name });
    setUploadError(""); setUploadOk("");
    try {
      const original = await compressUpload(file, 1400, 900_000);
      setAiPhoto({ name: file.name, original, processed: "", error: "", busy: true, details: null });
      try {
        const d = await api("/api/admin/product-image/enhance", { method: "POST", signal: timeoutSignal(120_000).signal, body: JSON.stringify({ dataUrl: original }) }); // Gemini image+OCR can take >25s default
        const raw = d?.dataUrl || d?.data?.dataUrl;
        if (!raw) throw new Error(d?.message || "AI Camera failed");
        const processed = await upscaleWhite(raw, 1600);
        setAiPhoto({ name: file.name, original, processed, error: "", busy: false, details: d?.details || null });
      } catch (err: any) {
        // Gemini quota/fail: honest message, original still usable.
        setAiPhoto({ name: file.name, original, processed: "", error: err?.message || "AI Camera failed", busy: false, details: err?.details || err?.data?.details || null });
      }
    } catch (err: any) {
      setUploadError(t("products.errUpload", { name: file.name, error: err?.message || "could not read photo" }));
      processNextPhoto();
    }
  }
  async function onFiles(files: File[] | FileList | null) {
    if (!files || files.length === 0) return;
    photoQueue.current.push(...Array.from(files));
    if (!aiPhoto) processNextPhoto();
    if (fileRef.current) fileRef.current.value = "";
  }

  // AI Camera read packet: fill form from editable extracted details.
  // Manually typed fields are never overwritten without confirm.
  function applyAiDetails() {
    const d = aiPhoto?.details; if (!d) return;
    const norm = (s: any) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    const cat = cats.find((c: any) => [d.category, d.subcategory].some((want: any) => {
      const w = norm(want); if (!w) return false;
      const n = norm(c.name);
      return n === w || n.startsWith(w + " ") || w.startsWith(n + " ") || norm(c.slug) === w.replace(/ /g, " ");
    }));
    const brandHit = brands.find((b: any) => String(b.name || "").toLowerCase() === String(d.brand || "").toLowerCase());
    const want: Partial<FormState> = {};
    if (d.name) want.name = d.name;
    if (cat) want.category = idOf(cat);
    if (d.brand) want.brand = brandHit ? idOf(brandHit) : d.brand;
    if (d.packageSize) want.packageSize = d.packageSize;
    if (d.unit) want.unit = d.unit;
    if (d.description) want.description = d.description;
    if (Array.isArray(d.tags) && d.tags.length) want.tags = d.tags.join(", ");
    if (typeof d.isImported === "boolean") want.isImported = d.isImported;
    if (d.suggestedPrice) want.price = String(d.suggestedPrice);
    const conflicts = Object.entries(want).filter(([k, v]) => {
      const cur: any = (form as any)[k];
      const isDefault = k === "category" || cur === "" || cur === false || cur === "pcs";
      return !isDefault && String(cur) !== String(v);
    }).map(([k]) => k);
    let patch = want;
    if (conflicts.length && !window.confirm(
      L(`Tumi likhso emon field ache: ${conflicts.join(", ")}. AI detail diye bodlabo? Cancel dile tomar likha thakbe.`,
        `You already typed: ${conflicts.join(", ")}. Replace with AI details? Cancel keeps yours.`))) {
      patch = { ...want }; conflicts.forEach(k => delete (patch as any)[k]);
    }
    setForm(f => ({ ...f, ...patch,
      physicalStock: f.physicalStock && f.physicalStock !== "0" ? f.physicalStock : "10" }));
    setUploadOk(L("✅ AI detail form-e boshe geche — check kore Save chapao",
                  "✅ AI details filled — check, then press Save"));
  }
  async function chooseAiPhoto(kind: "processed" | "original" | "retake") {
    if (!aiPhoto || aiPhoto.busy) return;
    if (kind === "retake") { setAiPhoto(null); processNextPhoto(); return; }
    const dataUrl = kind === "processed" ? aiPhoto.processed : aiPhoto.original;
    if (!dataUrl) return;
    setAiPhoto({ ...aiPhoto, busy: true });
    try { await uploadChosen(aiPhoto.name, dataUrl); applyAiDetails(); }
    catch (err: any) { setUploadError(t("products.errUpload", { name: aiPhoto.name, error: err?.message || "upload failed" })); }
    setAiPhoto(null); processNextPhoto();
  }

  function addImageUrl() {
    const u = imageUrl.trim();
    if (!u) return;
    if (!/^https?:\/\//i.test(u)) { setUploadError(L("ছবির লিংক http:// বা https:// দিয়ে শুরু হতে হবে", "Image link must start with http:// or https://")); return; }
    setForm(f => ({ ...f, images: [...f.images, u] }));
    setImageUrl("");
  }

  async function stock(id: string, type: string) {
    const q = prompt(t("products.stockQtyPrompt", {
      type: t(type === "StockIn" ? "products.stockInType" : "products.stockOutType"),
    }));
    if (!q) return;
    if (!Number.isInteger(Number(q)) || Number(q) <= 0) { setMsg(L("পরিমাণ ০-এর বেশি পূর্ণ সংখ্যা দিন", "Enter a whole quantity above 0")); return; }
    await api(`/api/admin/products/${id}/stock`, { method: "POST", body: JSON.stringify({ type, quantity: Number(q) }) })
      .then(load).catch(e => setMsg(e.message));
  }

  const input = "border rounded-xl px-3 py-2.5 outline-none focus:border-purple-500 bg-white w-full min-w-0";
  const label = "block text-xs font-bold text-slate-500 mb-1";
  // If the product's brand is a plain name not in the brand list, keep it selectable.
  const brandOptions = form.brand && !brands.some(b => idOf(b) === form.brand)
    ? [...brands, { _id: form.brand, name: form.brand }]
    : brands;

  return (
    <div>
      <h1 className="text-2xl sm:text-3xl font-black mb-4"><Package size={26} strokeWidth={2.2} aria-hidden="true" className="mr-2 inline-block shrink-0 align-[-4px] text-purple-700" />{t("products.title")}</h1>
      <p className="text-sm text-purple-700 font-bold -mt-2 mb-4"><Flame size={16} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" />{t("products.heroNote")}</p>
      {msg && <p className="bg-purple-50 text-purple-800 rounded-xl p-3 mb-3 text-sm break-words">{msg}</p>}
      <Reveal>
        <form ref={formRef} onSubmit={save} className="bg-white rounded-3xl shadow-sm p-4 sm:p-5 mb-5 scroll-mt-[128px] lg:scroll-mt-6">
          <div className="flex flex-wrap items-center gap-2 mb-4">
            <h2 className="font-black text-lg min-w-0 break-words">
              {editingId ? <><Pencil size={18} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" />{t("products.editTitle", { name: form.name || t("products.editFallback") })}</> : <><Plus size={18} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" />{t("products.addNew")}</>}
            </h2>
            {editingId && (
              <button type="button" onClick={cancelEdit}
                className="ml-auto shrink-0 whitespace-nowrap flex items-center gap-1 text-sm font-bold text-red-600 bg-red-50 px-3 py-1.5 rounded-full">
                <X size={15} /> {t("products.cancelEdit")}
              </button>
            )}
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 [&>*]:min-w-0">
            <div className="sm:col-span-2">
              <label className={label}>{t("products.name")}</label>
              <input required placeholder={t("products.namePlaceholder")} value={form.name}
                onChange={e => set({ name: e.target.value })} className={input} />
            </div>
            <div>
              <label className={label}>{t("products.category")}</label>
              <select required value={form.category} onChange={e => set({ category: e.target.value })} className={input}>
                <option value="">{t("products.chooseCategory")}</option>
                {cats.map(c => <option key={idOf(c)} value={idOf(c)}>{c.name}</option>)}
              </select>
            </div>
            <div>
              <label className={label}>{t("products.brand")}</label>
              <select value={form.brand} onChange={e => set({ brand: e.target.value })} className={input}>
                <option value="">{t("products.noBrand")}</option>
                {brandOptions.map(b => <option key={idOf(b)} value={idOf(b)}>{b.name}</option>)}
              </select>
            </div>

            <div>
              <label className={label}>{t("products.price")}</label>
              <input required type="number" min="0" step="any" placeholder={t("products.pricePlaceholder")} value={form.price}
                onChange={e => set({ price: e.target.value })} className={input} />
            </div>
            <div>
              <label className={label}>{t("products.discountPrice")}</label>
              <input type="number" min="0" step="any" placeholder={t("products.discountPlaceholder")} value={form.discountPrice}
                onChange={e => set({ discountPrice: e.target.value })} className={input} />
            </div>
            {!isOperator() && <div>
              <label className={label}>{t("products.purchasePrice")}</label>
              <input type="number" min="0" step="any" placeholder={t("products.purchasePlaceholder")} value={form.purchasePrice}
                onChange={e => set({ purchasePrice: e.target.value })} className={input} />
            </div>}
            <div>
              <label className={label}>{t("products.physicalStock")}</label>
              <input type="number" min="0" placeholder={t("products.stockPlaceholder")} value={form.physicalStock}
                onChange={e => set({ physicalStock: e.target.value })} className={input} />
            </div>

            <div>
              <label className={label}>{t("products.lowStockThreshold")}</label>
              <input type="number" min="0" placeholder="5" value={form.lowStockThreshold}
                onChange={e => set({ lowStockThreshold: e.target.value })} className={input} />
            </div>
            <div>
              <label className={label}>{t("products.packageSize")}</label>
              <input placeholder={t("products.packagePlaceholder")} value={form.packageSize}
                onChange={e => set({ packageSize: e.target.value })} className={input} />
            </div>
            <div>
              <label className={label}>{t("products.unit")}</label>
              <input placeholder={t("products.unitPlaceholder")} value={form.unit}
                onChange={e => set({ unit: e.target.value })} className={input} />
            </div>
            <div>
              <label className={label}>{t("products.sku")}</label>
              <input placeholder="SKU" value={form.sku}
                onChange={e => set({ sku: e.target.value })} className={input} />
            </div>

            <div>
              <label className={label}>{t("products.barcode")}</label>
              <input placeholder={t("products.barcode")} value={form.barcode}
                onChange={e => set({ barcode: e.target.value })} className={input} />
            </div>
            <div className="sm:col-span-2">
              <label className={label}>{t("products.tags")}</label>
              <input placeholder={t("products.tagsPlaceholder")} value={form.tags}
                onChange={e => set({ tags: e.target.value })} className={input} />
            </div>
            <div>
              <label className={label}>{t("products.description")}</label>
              <input placeholder={t("products.description")} value={form.description}
                onChange={e => set({ description: e.target.value })} className={input} />
            </div>
          </div>

          {/* flags */}
          <div className="flex flex-wrap gap-x-5 gap-y-2 mt-4">
            {([
              ["isImported", "products.flagImported", Globe],
              ["isFlashSale", "products.flagFlashSale", Zap],
              ["isBestSeller", "products.flagBestSeller", Trophy],
              ["isActive", "products.flagActive", CircleCheck],
            ] as [keyof FormState, TKey, LucideIcon][]).map(([key, textKey, FlagIcon]) => (
              <label key={key} className="flex items-center gap-2 font-medium text-sm cursor-pointer">
                <input type="checkbox" checked={!!form[key]}
                  onChange={e => set({ [key]: e.target.checked } as Partial<FormState>)}
                  className="w-5 h-5 accent-purple-600" />
                <FlagIcon size={15} strokeWidth={2.2} aria-hidden="true" className="shrink-0 text-purple-600" />{t(textKey)}
              </label>
            ))}
          </div>

          {/* images */}
          <div className="mt-5 border-t pt-4">
            <label className={label}>{t("products.images", { count: form.images.length })} <span className="text-red-600">*</span></label>
            {form.images.length > 0 && (
              <div className="flex flex-wrap gap-3 mb-3">
                {form.images.map((src, i) => (
                  <div key={src + i} className="relative w-24">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img decoding="async" loading="lazy" src={optimizedImage(src, 320)} alt="" className="w-24 h-24 object-cover rounded-2xl border bg-purple-50" />
                    {i === 0 && (
                      <span className="absolute top-1 left-1 bg-purple-600 text-white text-[10px] font-black px-2 py-0.5 rounded-full">{t("products.main")}</span>
                    )}
                    <button type="button" aria-label={t("products.removeImage")}
                      onClick={() => setForm(f => ({ ...f, images: f.images.filter((_, j) => j !== i) }))}
                      className="absolute -top-2 -right-2 bg-red-500 text-white rounded-full p-1 shadow">
                      <X size={13} />
                    </button>
                    {i !== 0 && (
                      <button type="button" title={t("products.makeMainTitle")}
                        onClick={() => setForm(f => ({ ...f, images: [f.images[i], ...f.images.filter((_, j) => j !== i)] }))}
                        className="mt-1 w-full flex items-center justify-center gap-1 text-[11px] font-bold text-purple-700 bg-purple-50 rounded-full py-1">
                        <Star size={11} /> {t("products.makeMain")}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
            <div className="grid sm:grid-cols-2 gap-3 [&>*]:min-w-0">
              <div>
                <div className="grid grid-cols-2 gap-2">
                <label className="flex items-center gap-2 grad text-white font-black rounded-xl px-3 py-3 cursor-pointer justify-center whitespace-nowrap">
                  <Upload size={18} /> {upload ? t("products.uploading") : (t("products.uploadImage") === "Upload images" ? "Upload / Gallery" : "\u0986\u09aa\u09b2\u09cb\u09a1 / \u0997\u09cd\u09af\u09be\u09b2\u09be\u09b0\u09bf")}
                  <input ref={fileRef} type="file" accept="image/*" multiple className="hidden"
                    disabled={!!upload} onChange={e => { const f = Array.from(e.target.files || []); e.target.value = ""; onFiles(f); }} />
                </label>
                {/* King: product photo straight from phone camera */}
                <label className="flex items-center gap-2 bg-emerald-600 text-white font-black rounded-xl px-3 py-3 cursor-pointer justify-center whitespace-nowrap">
                  <Camera size={18} /> {upload ? t("products.uploading") : "AI Camera"}
                  <input type="file" accept="image/*" capture="environment" className="hidden"
                    disabled={!!upload} onChange={e => { const f = Array.from(e.target.files || []); e.target.value = ""; onFiles(f); }} />
                </label>
                </div>
                {upload && (
                  <div className="mt-2">
                    <div className="h-2.5 bg-purple-50 rounded-full overflow-hidden">
                      <div className="h-full grad transition-all"
                        style={{ width: `${Math.round((upload.done / upload.total) * 100)}%` }} />
                    </div>
                    <p className="text-xs text-slate-500 mt-1">
                      {t("products.uploadProgress", { done: upload.done, total: upload.total, name: upload.name })}
                    </p>
                  </div>
                )}
                {pendingPreviews.length > 0 && (
                  <div className="flex flex-wrap gap-3 mt-2">
                    {pendingPreviews.map(x => (
                      <div key={x.url} className="relative w-24">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={x.url} alt={x.name} className="w-24 h-24 object-cover rounded-2xl border bg-purple-50 opacity-70" />
                        <span className="absolute inset-x-1 bottom-1 bg-purple-600 text-white text-[10px] font-black px-2 py-0.5 rounded-full text-center">{t("products.uploading")}</span>
                      </div>
                    ))}
                  </div>
                )}
                {aiPhoto && (
                  <div className="mt-3 border-2 border-purple-200 rounded-2xl p-3 bg-purple-50/60">
                    <p className="font-black text-sm mb-2">AI Camera — {aiPhoto.busy ? L("\u09b8\u09be\u09a6\u09be background + high scale \u09b9\u099a\u09cd\u099b\u09c7\u2026", "Making white background + high scale\u2026") : L("\u09a6\u09c7\u0996\u09c7 \u09aa\u099b\u09a8\u09cd\u09a6 \u0995\u09b0\u09cb", "Check and choose")}</p>
                    <div className="grid grid-cols-2 gap-2">
                      <figure><img src={aiPhoto.original} alt="Original" className="w-full h-36 object-contain rounded-xl border bg-white" /><figcaption className="text-[11px] font-bold text-center mt-1">{L("\u0986\u0997\u09c7\u09b0 \u099b\u09ac\u09bf", "Before / Original")}</figcaption></figure>
                      <figure>{aiPhoto.processed ? <img src={aiPhoto.processed} alt="AI white background" className="w-full h-36 object-contain rounded-xl border bg-white" /> : <div className="w-full h-36 grid place-items-center rounded-xl border bg-white text-xs font-bold text-slate-400 px-2 text-center">{aiPhoto.busy ? "AI Camera\u2026" : L("\u09b9\u09af\u09bc\u09a8\u09bf", "Not available")}</div>}<figcaption className="text-[11px] font-bold text-center mt-1">{L("\u09aa\u09b0\u09c7 \u2014 \u09b8\u09be\u09a6\u09be bg, high scale", "After \u2014 white bg, high scale")}</figcaption></figure>
                    </div>
                    {aiPhoto.details && !aiPhoto.busy && (
                      <div className="mt-3 bg-white rounded-xl border p-3">
                        <p className="font-black text-sm mb-2">{L("Packet pore detail", "Details read from packet")} — {L("edit kora jabe", "editable")}</p>
                        <div className="grid gap-2">
                          {([["name",L("Nam (gm/ml shoho)","Name (with gm/ml)")],["brand","Brand"],
                             ["category","Category"],["subcategory","Subcategory"],["variant","Variant"],
                             ["packageSize","Package size"],["description","Description"]] as [string,string][]).map(([k,lab]) => (
                            <label key={k} className="block">
                              <span className="text-[11px] font-bold text-slate-500">{lab}
                                {aiPhoto.details.uncertainFields?.includes(k) && <span className="ml-1 text-amber-600">⚠ {L("sure na, check koro","uncertain, check")}</span>}
                                {aiPhoto.details.confidence?.[k] != null && <span className="ml-1 text-slate-400">{Math.round(aiPhoto.details.confidence[k]*100)}%</span>}
                              </span>
                              <input value={aiPhoto.details[k] || ""}
                                onChange={e => setAiPhoto(a => a ? { ...a, details: { ...a.details, [k]: e.target.value } } : a)}
                                className={`border rounded-lg px-2.5 py-2 w-full text-sm ${aiPhoto.details.uncertainFields?.includes(k) ? "border-amber-400 bg-amber-50" : ""}`} />
                            </label>))}
                          <label className="block"><span className="text-[11px] font-bold text-slate-500">Tags / SEO</span>
                            <input value={(aiPhoto.details.tags || []).join(", ")}
                              onChange={e => setAiPhoto(a => a ? { ...a, details: { ...a.details, tags: e.target.value.split(",").map((x: string) => x.trim()).filter(Boolean) } } : a)}
                              className="border rounded-lg px-2.5 py-2 w-full text-sm" /></label>
                          <div className="flex flex-wrap gap-3 text-sm font-bold">
                            <label className="flex items-center gap-1.5">
                              <input type="checkbox" className="w-4 h-4 accent-purple-600"
                                checked={aiPhoto.details.isImported === true}
                                onChange={e => setAiPhoto(a => a ? { ...a, details: { ...a.details, isImported: e.target.checked } } : a)} />
                              Imported {aiPhoto.details.originEvidence ? `(${aiPhoto.details.originEvidence})` : ""}
                            </label>
                            {aiPhoto.details.suggestedPrice
                              ? <span className="text-purple-700">{L("Suggested price (packet MRP)","Suggested price (packet MRP)")}: ৳{aiPhoto.details.suggestedPrice} — {aiPhoto.details.priceEvidence}</span>
                              : <span className="text-slate-400">{L("Price packet-e nai — nije likho","No price on packet — type it")}</span>}
                            <span className="text-slate-400">Stock: 10</span>
                          </div>
                        </div>
                      </div>
                    )}
                    {aiPhoto.error && <p className="text-xs text-amber-800 bg-amber-50 rounded-xl p-2 mt-2 font-bold">{aiPhoto.error} — {L("\u0986\u0997\u09c7\u09b0 \u099b\u09ac\u09bf\u099f\u09be\u0987 use \u0995\u09b0\u09a4\u09c7 \u09aa\u09be\u09b0\u09ac\u09c7", "you can use the original photo")}</p>}
                    <div className="grid grid-cols-3 gap-2 mt-3">
                      <button type="button" disabled={aiPhoto.busy || !aiPhoto.processed} onClick={() => chooseAiPhoto("processed")} className="grad text-white font-black rounded-xl px-2 py-2.5 text-sm disabled:opacity-40">{L("\u09b8\u09be\u09a6\u09be bg use \u0995\u09b0\u09cb", "Use white-bg")}</button>
                      <button type="button" disabled={aiPhoto.busy} onClick={() => chooseAiPhoto("original")} className="bg-white border font-black rounded-xl px-2 py-2.5 text-sm disabled:opacity-40">{L("\u0986\u0997\u09c7\u09b0\u099f\u09be use \u0995\u09b0\u09cb", "Use original")}</button>
                      <button type="button" disabled={aiPhoto.busy} onClick={() => chooseAiPhoto("retake")} className="bg-red-50 text-red-600 font-black rounded-xl px-2 py-2.5 text-sm disabled:opacity-40">{L("\u0986\u09ac\u09be\u09b0 \u09a4\u09cb\u09b2\u09cb", "Retake")}</button>
                    </div>
                  </div>
                )}
                {uploadOk && <p className="text-sm text-emerald-700 bg-emerald-50 rounded-xl p-2.5 mt-2 font-bold">{uploadOk}</p>}
                {uploadError && <p className="text-sm text-red-600 bg-red-50 rounded-xl p-2.5 mt-2">{uploadError}</p>}
              </div>
              <div className="flex gap-2 items-start">
                <input placeholder={t("products.imageUrlPlaceholder")} value={imageUrl}
                  onChange={e => setImageUrl(e.target.value)}
                  onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); addImageUrl(); } }}
                  className={input} />
                <button type="button" onClick={addImageUrl}
                  className="shrink-0 whitespace-nowrap flex items-center gap-1 bg-purple-50 text-purple-700 font-black rounded-xl px-4 py-2.5">
                  <ImagePlus size={17} /> {t("products.add")}
                </button>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap gap-2 mt-5">
            <button disabled={saving || !!upload}
              className="grad text-white font-black rounded-xl px-6 py-3 disabled:opacity-50 whitespace-nowrap">
              {saving ? t("products.saving") : editingId ? <><Save size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" />{t("products.saveChanges")}</> : <><Plus size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" />{t("products.addProduct")}</>}
            </button>
            {editingId && (
              <button type="button" onClick={cancelEdit}
                className="font-bold rounded-xl px-5 py-3 bg-purple-50 text-purple-700 whitespace-nowrap">{t("products.cancel")}</button>
              )}
          </div>
        </form>
      </Reveal>

      <input value={search} onChange={e => setSearch(e.target.value)} placeholder={t("products.searchPlaceholder")}
        className={input + " mb-3 max-w-md"} />
      {loading && <div className="bg-white rounded-3xl h-40 animate-pulse mb-3" />}
      <div className="md:hidden space-y-2.5 mb-3">
        {items.map(p => {
          const thumb = imageUrls(p.images?.length ? p.images : p.image)[0];
          return (
            <article key={p._id} className={`bg-white rounded-3xl shadow-sm p-3.5 ${editingId === p._id ? "ring-2 ring-purple-500" : ""}`}>
              <div className="flex gap-3 items-start min-w-0">
                {thumb ? <img decoding="async" loading="lazy" src={optimizedImage(thumb, 192)} alt="" className="w-14 h-14 object-cover rounded-xl border bg-purple-50 shrink-0" />
                  : <span className="w-14 h-14 grid place-items-center rounded-xl bg-purple-50 text-xl shrink-0"><Package size={20} strokeWidth={2.2} aria-hidden="true" className="inline-block shrink-0" /></span>}
                <div className="min-w-0 flex-1">
                  <b className="block break-words leading-snug">{p.name}</b>
                  <span className="block text-xs text-slate-400 break-words">{[p.sku, p.brand?.name, p.packageSize, p.category?.name].filter(Boolean).join(" • ")}</span>
                  <span className="block mt-1 font-black">{taka(p.discountPrice || p.price)}
                    {p.discountPrice ? <span className="text-slate-400 line-through ml-1 font-bold">{taka(p.price)}</span> : ""}
                    <span className={`ml-2 text-sm ${p.availableStock === 0 ? "text-red-600" : p.availableStock <= (p.lowStockThreshold ?? 5) ? "text-amber-600" : "text-slate-500"}`}>
                      {t("products.colStock")}: {p.availableStock}</span>
                  </span>
                  <span className="block text-xs text-slate-400">{t("products.colReserved")}: {p.reservedStock} • {t("products.colSold")}: {p.soldCount} • {p.isActive ? <><span className="mr-1 inline-block h-2 w-2 rounded-full bg-green-500 align-middle" />{t("products.active")}</> : <><span className="mr-1 inline-block h-2 w-2 rounded-full bg-slate-300 align-middle" />{t("products.inactive")}</>}</span>
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5 mt-3">
                <button onClick={() => startEdit(p)} className="inline-flex items-center gap-1 grad text-white font-bold px-3 py-2 rounded-full text-sm"><Pencil size={13} /> {t("products.edit")}</button>
                <button onClick={() => stock(p._id, "StockIn")} className="bg-green-50 text-green-700 font-bold px-3 py-2 rounded-full text-sm"><PackagePlus size={15} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" />{t("products.stockIn")}</button>
                <button onClick={() => stock(p._id, "StockOut")} className="bg-red-50 text-red-600 font-bold px-3 py-2 rounded-full text-sm"><PackageMinus size={15} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" />{t("products.stockOut")}</button>
                <button onClick={() => api(`/api/admin/products/${p._id}`, { method: "PATCH", body: JSON.stringify({ isActive: !p.isActive }) }).then(load).catch(e => setMsg(e.message))}
                  className="bg-purple-50 text-purple-700 font-bold px-3 py-2 rounded-full text-sm"><Power size={15} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" />{p.isActive ? t("products.deactivate") : t("products.activate")}</button>
              </div>
            </article>
          );
        })}
        {!loading && items.length === 0 && <p className="bg-white rounded-3xl p-6 text-center text-slate-400">{t("products.empty")}</p>}
      </div>
      <Reveal>
        <div className="hidden md:block bg-white rounded-3xl shadow-sm overflow-x-auto max-w-full">
          <table className="w-full text-sm min-w-[820px]">
            <thead>
              <tr className="text-left text-slate-500 border-b">
                <th className="p-3">{t("products.colImage")}</th><th>{t("products.colProduct")}</th><th>{t("products.colCategory")}</th><th>{t("products.colPrice")}</th>
                <th>{t("products.colStock")}</th><th>{t("products.colReserved")}</th><th>{t("products.colSold")}</th><th>{t("products.colStatus")}</th><th>{t("products.colActions")}</th>
              </tr>
            </thead>
            <tbody>
              {items.map(p => {
                const thumb = imageUrls(p.images?.length ? p.images : p.image)[0];
                return (
                  <tr key={p._id} className={`border-b last:border-0 hover:bg-purple-50/50 ${editingId === p._id ? "bg-purple-50" : ""}`}>
                    <td className="p-3">
                      {thumb ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img decoding="async" loading="lazy" src={optimizedImage(thumb, 192)} alt="" className="w-12 h-12 object-cover rounded-xl border bg-purple-50" />
                      ) : (
                        <span className="w-12 h-12 grid place-items-center rounded-xl bg-purple-50 text-xl"><Package size={20} strokeWidth={2.2} aria-hidden="true" className="inline-block shrink-0" /></span>
                      )}
                    </td>
                    <td className="font-medium max-w-[200px] break-words">
                      {p.name}
                      <span className="block text-xs text-slate-400">
                        {p.sku}{p.brand?.name ? ` • ${p.brand.name}` : ""}{p.packageSize ? ` • ${p.packageSize}` : ""}
                      </span>
                      <span className="text-xs">
                        {p.isFlashSale && <Zap size={14} strokeWidth={2.2} aria-hidden="true" className="mr-1 inline-block shrink-0 align-[-2px] text-amber-500" />}{p.isBestSeller && <Trophy size={14} strokeWidth={2.2} aria-hidden="true" className="mr-1 inline-block shrink-0 align-[-2px] text-amber-500" />}{p.isImported && <Globe size={14} strokeWidth={2.2} aria-hidden="true" className="inline-block shrink-0 align-[-2px] text-sky-600" />}
                      </span>
                    </td>
                    <td>{p.category?.name}</td>
                    <td>{taka(p.discountPrice || p.price)}{p.discountPrice ? <span className="text-slate-400 line-through ml-1">{taka(p.price)}</span> : ""}</td>
                    <td><b className={p.availableStock === 0 ? "text-red-600" : p.availableStock <= (p.lowStockThreshold ?? 5) ? "text-amber-600" : ""}>{p.availableStock}</b></td>
                    <td>{p.reservedStock}</td><td>{p.soldCount}</td>
                    <td>{p.isActive ? <><span className="mr-1 inline-block h-2 w-2 rounded-full bg-green-500 align-middle" />{t("products.active")}</> : <><span className="mr-1 inline-block h-2 w-2 rounded-full bg-slate-300 align-middle" />{t("products.inactive")}</>}</td>
                    <td className="whitespace-nowrap">
                      <button onClick={() => startEdit(p)}
                        className="inline-flex items-center gap-1 grad text-white font-bold px-3 py-1.5 rounded-full mr-1">
                        <Pencil size={13} /> {t("products.edit")}
                      </button>
                      <button onClick={() => stock(p._id, "StockIn")} className="text-green-700 font-bold px-2"><PackagePlus size={15} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" />{t("products.stockIn")}</button>
                      <button onClick={() => stock(p._id, "StockOut")} className="text-red-600 font-bold px-2"><PackageMinus size={15} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" />{t("products.stockOut")}</button>
                      <button onClick={() => api(`/api/admin/products/${p._id}`, { method: "PATCH", body: JSON.stringify({ isActive: !p.isActive }) }).then(load).catch(e => setMsg(e.message))}
                        className="text-purple-700 font-bold px-2"><Power size={15} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" />{p.isActive ? t("products.deactivate") : t("products.activate")}</button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!loading && items.length === 0 && <p className="p-6 text-center text-slate-400">{t("products.empty")}</p>}
        </div>
      </Reveal>
    </div>
  );
}
