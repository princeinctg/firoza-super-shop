"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Pencil, X, Upload, ImagePlus, Star, Camera,
  CircleCheck, Flame, Globe, LucideIcon, Package, PackageMinus, PackagePlus, Plus, Power, Save, Trophy, Zap,
} from "lucide-react";
import { Reveal } from "@/components/Shell";
import VoiceProduct from "@/components/VoiceProduct";
import CodeScanner from "@/components/CodeScanner";
import SmartCameraSearch from "@/components/SmartCameraSearch";
import type { VoiceProductResult } from "@/lib/voice-product";
import { api, taka, isOperator, timeoutSignal } from "@/lib/api";
import { useLang, type TFunc, type TKey } from "@/lib/i18n";
import { optimizedImage, compressUpload } from "@/lib/image";
import { aiCameraServer, aiCameraDetailOnly, AI_WHITE_BG_AUTO, preloadAiModel, readProductDetails } from "@/lib/ai-camera";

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
  const [scanBarcode, setScanBarcode] = useState(false); // King 2026-12-29 barcode scan fill
  const [saving, setSaving] = useState(false);
  const [imageUrl, setImageUrl] = useState("");
  const [upload, setUpload] = useState<{ done: number; total: number; name: string } | null>(null);
  const [uploadError, setUploadError] = useState("");
  const [uploadOk, setUploadOk] = useState("");
  const [pendingPreviews, setPendingPreviews] = useState<{ name: string; url: string }[]>([]);
  // King 2026-12-24 "AI Camera" multiple-pic power: front/back/side photos,
  // each auto white-bg + high-scale, reorder/delete/set-cover, merged
  // packet details from ALL pics, then "Use all" saves to MongoDB.
  type AiPhoto = { id: string; name: string; side: string; original: string;
    processed: string; processedKind?: string; error: string; note?: string; busy: boolean; details: any;
    choice: "processed" | "original" };
  const [aiPhotos, setAiPhotos] = useState<AiPhoto[]>([]);
  const [aiDetails, setAiDetails] = useState<any>(null);
  const [aiCoverId, setAiCoverId] = useState("");
  const aiQueue = useRef<{ id: string; file: File }[]>([]);
  const aiProcessing = useRef(false);
  const aiDetailsEdited = useRef(false);
  const aiSeq = useRef(0);
  const aiGen = useRef(0); // bumped on AI Camera Close: stale detail must not refill form
  const aiUploading = useRef(false);
  const galleryBusy = useRef(false);
  const saveGen = useRef(0); // bumped on successful add: stale detail must not refill a fresh form
  const draftReady = useRef(false);
  const pasteQueue = useRef<File[]>([]); // King: multiple paste — queue, never drop
  const formRef = useRef<HTMLFormElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);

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

  // King 2026-12-26: "product search dilam ashe, edit korte pari na".
  // Root cause: deep-link edit ran ONCE on mount only. Searching from
  // global search while already on /products does not remount this page,
  // so tapping a result changed the URL and nothing opened; a second
  // product could never open either. Fix: Shell dispatches an event for
  // every tap, and we fetch that exact product directly (no race with
  // whatever list happens to be loaded) then open the editor.
  const handledEditKey = useRef("");
  function openEditById(id: string, name: string, key: string) {
    if (!id || handledEditKey.current === key) return;
    handledEditKey.current = key;
    if (name) setSearch(name);
    const findIn = (d: any) => listOf(d).find((x: any) => String(x._id) === id);
    api("/api/admin/products?search=" + encodeURIComponent(name || ""))
      .then((d: any) => findIn(d) || api("/api/admin/products?search=").then(findIn))
      .then((found: any) => {
        if (found) startEdit(found);
        else setMsg(L("Product pawa jay nai \u2014 abar search koro", "Product not found \u2014 search again"));
      })
      .catch((e: any) => setMsg(e.message));
  }
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const q = params?.get("search");
    const editId = params?.get("edit");
    if (q && !editId) setSearch(q);
    if (editId) openEditById(editId, q || "", editId + "|mount");
    if (params?.get("new")) setTimeout(() => {
      formRef.current?.scrollIntoView({ block: "start" });
      formRef.current?.querySelector<HTMLInputElement>("input")?.focus();
    }, 350);
    const onEdit = (e: any) => {
      const d = e?.detail || {};
      openEditById(String(d.id || ""), String(d.name || ""), String(d.key || d.id || ""));
    };
    window.addEventListener("firoza-edit-product", onEdit);
    return () => window.removeEventListener("firoza-edit-product", onEdit);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const set = (patch: Partial<FormState>) => setForm(f => ({ ...f, ...patch }));

  // King 2026-12-26 owner phone: low-RAM phone-e camera/gallery theke
  // fire WebView reload hole form faka hoye jaito (King-er phone-e
  // RAM beshi, hoito na). Draft localStorage-e thake — reload holeo
  // nam/price/pic URL fire ashe. Successful add/cancel-e clear.
  const DRAFT_KEY = "firoza-product-draft-v1";
  useEffect(() => {
    try {
      const raw = localStorage.getItem(DRAFT_KEY);
      if (raw) {
        const d = JSON.parse(raw);
        if (d && (d.form?.name || d.form?.images?.length)) {
          setForm(f => ({ ...f, ...d.form, category: d.form.category || f.category }));
          if (d.editingId) setEditingId(d.editingId);
          setMsg(L("Ager lekha fire ashse — check kore Save/Add chapao",
                   "Your previous entry was restored — check it, then Save/Add"));
        }
      }
    } catch {}
    draftReady.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!draftReady.current) return;
    const id = setTimeout(() => {
      try {
        if (form.name || form.images.length || form.price)
          localStorage.setItem(DRAFT_KEY, JSON.stringify({ form, editingId }));
        else localStorage.removeItem(DRAFT_KEY);
      } catch {}
    }, 400);
    return () => clearTimeout(id);
  }, [form, editingId]);

  function startEdit(p: any) {
    setEditingId(p._id);
    setMsg(L("\u270f\ufe0f Edit: ", "\u270f\ufe0f Editing: ") + (p.name || ""));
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
    // Instant scroll to the form (smooth scroll + open keyboard on the
    // app WebView made Edit look dead). Close keyboard first, then jump;
    // nudge for the sticky header on old WebViews without scroll-margin.
    try { (document.activeElement as HTMLElement | null)?.blur?.(); } catch {}
    requestAnimationFrame(() => {
      const el = formRef.current;
      if (!el) return;
      el.scrollIntoView({ block: "start" });
      const top = el.getBoundingClientRect().top;
      if (top < 120) window.scrollBy(0, top - 128);
    });
  }


  // King 2026-12-29: voice product/price — confirm preview first, never auto-save.
  function applyVoiceProduct(r: VoiceProductResult) {
    if (r.matched) startEdit(r.matched);
    const sizeName = r.packageSize && r.name && !r.name.toLowerCase().includes(r.packageSize.toLowerCase())
      ? `${r.name} ${r.packageSize}` : r.name;
    setForm(f => ({ ...f,
      name: r.matched ? f.name : (sizeName || f.name),
      price: r.price !== null ? String(r.price) : f.price,
      discountPrice: r.discountPrice !== null ? String(r.discountPrice) : f.discountPrice,
      physicalStock: r.stock !== null ? String(r.stock) : f.physicalStock,
      packageSize: r.packageSize || f.packageSize,
      unit: r.unit || f.unit,
      category: idOf(r.category) || f.category,
      brand: idOf(r.brand) || f.brand,
    }));
    setMsg(L("🎙️ Voice detail form-e boshe geche — price check kore Save/Add chapao",
             "🎙️ Voice details filled — check the price, then Save/Add"));
    requestAnimationFrame(() => formRef.current?.scrollIntoView({ block: "start" }));
  }
  async function voicePriceUpdate(r: VoiceProductResult) {
    if (!r.matched || r.price === null) return;
    await api(`/api/admin/products/${r.matched._id}`, { method: "PATCH", signal: timeoutSignal(90_000).signal,
      body: JSON.stringify({ price: r.price, ...(r.stock !== null ? { physicalStock: r.stock } : {}) }) });
    setMsg(L(`✅ ${r.matched.name} dam ${taka(r.price)} hoise`, `✅ ${r.matched.name} price set to ${taka(r.price)}`));
    load();
  }

  function cancelEdit() {
    try { localStorage.removeItem("firoza-product-draft-v1"); } catch {}
    setEditingId(null);
    setForm({ ...EMPTY, category: cats[0] ? idOf(cats[0]) : "" });
    setImageUrl("");
    setUploadError("");
    setUploadOk("");
  }

  async function save(e: any) {
    e.preventDefault();
    if (saving) return;
    let eff: FormState = { ...form, images: [...form.images] };
    let brandNote = "";
    // King 2026-12-26: "Product add dilam kaj kore na" (app + browser).
    // Root causes: (1) Upload/AI Camera pics only enter form.images via
    // "Use all" — pressing Add first failed with the error message at
    // the TOP of the page, off-screen on the phone, so Add looked dead.
    // (2) A new AI brand NAME was sent as-is; the live server needs a
    // brand ObjectId, so the add was rejected (also off-screen).
    // Fix: Add now auto-uploads ready pics + fills AI details, resolves
    // or creates the brand, and the message shows beside the button.
    // Owner-phone fix: gallery pic already uploaded + nam/price likha
    // thakle detail-read (retry shoho 40s+) Add atkabe na. Detail
    // pore ashle saveGen guard fresh form-e bosha bondho kore.
    const readyToSave = !!(form.name.trim() && Number(form.price) > 0 && form.images.length);
    if (aiPhotos.some(p => p.busy) || aiUploading.current || (galleryBusy.current && !readyToSave))
      return setMsg(L("Pic upload/detail pora cholche — detail form-e bosle Add chapao, ektu wait koro",
                      "Photo upload/detail read is running — press Add once details fill the form, please wait"));
    const readyAi = aiPhotos.filter(p => !p.busy && (p.choice === "processed" ? p.processed : p.original));
    try {
      if (readyAi.length) {
        aiUploading.current = true;
        const urls = await uploadReadyAiPhotos();
        eff = { ...eff, images: aiCoverId ? [urls[0], ...eff.images, ...urls.slice(1)] : [...eff.images, ...urls] };
        const d = aiDetails;
        if (d) {
          const norm = (x: any) => String(x || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
          const cat = cats.find((c: any) => [d.category, d.subcategory].some((want: any) => {
            const w = norm(want); if (!w) return false;
            const n = norm(c.name);
            return n === w || n.startsWith(w + " ") || w.startsWith(n + " ");
          }));
          const categoryIsDefault = !eff.category || (cats[0] && eff.category === idOf(cats[0]));
          eff = { ...eff,
            name: eff.name || d.name || "",
            category: cat && categoryIsDefault ? idOf(cat) : eff.category,
            brand: eff.brand || d.brand || "",
            packageSize: eff.packageSize || d.packageSize || "",
            description: eff.description || d.description || "",
            tags: eff.tags || (Array.isArray(d.tags) ? d.tags.join(", ") : ""),
            price: eff.price || (d.suggestedPrice ? String(d.suggestedPrice) : ""),
            isImported: typeof d.isImported === "boolean" ? d.isImported : eff.isImported,
          };
        }
        setForm(eff);
        setAiPhotos([]); setAiDetails(null); setAiCoverId(""); aiDetailsEdited.current = false;
      }
      // Categories may have failed to load while the server was waking:
      // refetch once instead of failing the add with an empty category.
      if (!eff.category) {
        const list = await api("/api/categories").then(listOf).catch(() => []);
        if (list.length) { setCats(list); eff = { ...eff, category: idOf(list[0]) }; }
      }
      // Brand must reach the live server as an ObjectId: reuse the
      // existing brand or create it (same flow as the import pages).
      if (eff.brand && !/^[a-f0-9]{24}$/i.test(eff.brand)) {
        // King 2026-12-26: No.1/Fresh boshe na — parent Meghna Group.
        // Same parent rule for known sub-brands so AI/manual add never
        // recreates a removed sub-brand.
        const parentBrand: Record<string,string> = {
          "no 1":"Meghna Group","no1":"Meghna Group","fresh":"Meghna Group",
          "meghna":"Meghna Group","bisk club":"Pran","mr noodles":"Pran",
          "mithai":"Pran","mama":"Pran","whiteplus":"Square","kool":"Square",
          "radhuni":"Square","ruchi":"Square","meril":"Square",
          "signal":"Unilever","vatika":"Dabur","bakeman s":"Akij","hi5":"Akij",
          "yummy":"Akij","funtastic":"Akij","happy bite":"IFAD","marks":"Abul Khair Group",
          "center fresh":"Perfetti Van Melle","mentos":"Perfetti Van Melle","kitkat":"Nestlé","belleame":"New Zealand Dairy",
        };
        const name = parentBrand[eff.brand.trim().toLowerCase().replace(/[^a-z0-9]+/g," ").trim()] || eff.brand.trim();
        const norm = (x: any) => String(x || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
        let hit = brands.find((x: any) => norm(x.name) === norm(name));
        if (!hit) {
          const list = await api("/api/admin/brands").then(listOf).catch(() => []);
          if (list.length) setBrands(list);
          hit = list.find((x: any) => norm(x.name) === norm(name));
        }
        if (!hit) {
          const d = await api("/api/admin/brands", { method: "POST",
            body: JSON.stringify({ name, slug: norm(name).replace(/ /g, "-"), isActive: true }) }).catch(() => null);
          hit = d?.data || d;
          if (hit?._id) setBrands(bs => [...bs, hit]);
        }
        eff = { ...eff, brand: hit?._id ? String(hit._id) : "" };
        if (!eff.brand)
          brandNote = L(" (brand add hoyni \u2014 pore edit kore brand dio)",
                        " (brand could not be added \u2014 edit later to set the brand)");
      }
    } catch (err: any) {
      return setMsg(err.message);
    } finally {
      aiUploading.current = false;
      setUpload(null);
    }
    // Offline-kept pics (data URLs in the form/draft): upload them now
    // that Save is pressed; if the server is still down uploadChosen
    // returns the data URL again and the draft stays for the next try.
    if (eff.images.some(x => x.startsWith("data:image/"))) {
      const uploaded: string[] = [];
      for (const img of eff.images)
        uploaded.push(img.startsWith("data:image/") ? await uploadChosen("photo", img, false) : img);
      eff = { ...eff, images: uploaded };
      setForm(eff);
    }
    const price = Number(eff.price);
    const discountPrice = eff.discountPrice === "" ? null : Number(eff.discountPrice);
    if (!eff.name.trim()) return setMsg(t("products.errName"));
    if (!eff.category) return setMsg(t("products.errCategory"));
    if (!(price > 0)) return setMsg(t("products.errPrice"));
    if (discountPrice != null && (!(discountPrice > 0) || discountPrice >= price))
      return setMsg(t("products.errDiscount"));
    const stockN = Number(eff.physicalStock), thresholdN = Number(eff.lowStockThreshold);
    if (!Number.isInteger(stockN) || stockN < 0)
      return setMsg(L("মজুদ ০ বা তার বেশি পূর্ণ সংখ্যা হতে হবে", "Stock must be a whole number, 0 or more"));
    if (!Number.isInteger(thresholdN) || thresholdN < 0)
      return setMsg(L("কম-মজুদ সতর্কতা ০ বা তার বেশি পূর্ণ সংখ্যা হতে হবে", "Low-stock threshold must be a whole number, 0 or more"));
    if (eff.purchasePrice !== "" && !(Number(eff.purchasePrice) >= 0))
      return setMsg(L("ক্রয়মূল্য ০ বা তার বেশি হতে হবে", "Purchase price must be 0 or more"));

    // King rule: product pic is MUST — no save without at least one image.
    if (upload) return setMsg(L("ছবি upload হচ্ছে — শেষ হলে Save চাপো", "Image is uploading — press Save when it finishes"));
    if (!eff.images.some(x => x.trim()))
      return setMsg(L("ছবি must — অন্তত ১টা product pic দাও, তারপর Save হবে", "Product picture is required — add at least 1 image, then Save"));
    const payload: any = {
      name: eff.name.trim(),
      category: eff.category,
      price,
      discountPrice: editingId ? discountPrice : discountPrice ?? undefined,
      ...(isOperator() ? {} : { purchasePrice: eff.purchasePrice === "" ? (editingId ? null : undefined) : Number(eff.purchasePrice) }),
      physicalStock: stockN,
      lowStockThreshold: thresholdN,
      packageSize: eff.packageSize.trim(),
      unit: eff.unit.trim() || "pcs",
      description: eff.description.trim(),
      tags: eff.tags.split(",").map(t => t.trim()).filter(Boolean),
      isImported: eff.isImported,
      isFlashSale: eff.isFlashSale,
      isBestSeller: eff.isBestSeller,
      isActive: eff.isActive,
      images: eff.images,
    };
    // Only send brand/sku/barcode when set — empty strings can clash with
    // unique indexes / ObjectId casting on the server.
    if (eff.brand) payload.brand = eff.brand;
    else if (editingId) payload.brand = null;
    if (eff.sku.trim()) payload.sku = eff.sku.trim();
    if (eff.barcode.trim()) payload.barcode = eff.barcode.trim();

    setSaving(true);
    setMsg(L("⏳ Save hocche — net slow hole ektu wait koro, bar bar chapba na",
             "⏳ Saving — on a slow connection please wait, don't tap repeatedly"));
    try {
      if (editingId) {
        await api(`/api/admin/products/${editingId}`, { method: "PATCH", signal: timeoutSignal(90_000).signal, body: JSON.stringify(payload) });
        setMsg(t("products.updated", { name: payload.name }) + brandNote);
        cancelEdit();
      } else {
        try {
          await api("/api/admin/products", { method: "POST", signal: timeoutSignal(90_000).signal, body: JSON.stringify(payload) });
        } catch (err: any) {
          // Slow owner network: server may have created the product
          // but the response was lost. Check by exact name before
          // telling the owner it failed (and never double-create).
          const st = err?.status;
          if (st && st < 500 && st !== 429) throw err;
          const found = await api("/api/admin/products?search=" + encodeURIComponent(payload.name))
            .then((d: any) => listOf(d).find((x: any) =>
              String(x.name || "").trim().toLowerCase() === payload.name.trim().toLowerCase()))
            .catch(() => null);
          if (!found) throw err;
        }
        saveGen.current++;
        try { localStorage.removeItem("firoza-product-draft-v1"); } catch {}
        setMsg(t("products.added", { name: payload.name }) + brandNote);
        setForm({ ...EMPTY, category: eff.category });
        setImageUrl("");
      }
      load();
    } catch (err: any) {
      setMsg(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function uploadChosen(name: string, dataUrl: string, append = true) {
    // Owner-phone fix: 25s default timeout slow mobile data-e upload
    // mere dito. 90s + ekbar auto-retry (network/5xx/429 hole).
    let d: any = null; let lastErr: any = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        d = await api("/api/admin/upload/image", { method: "POST",
          signal: timeoutSignal(90_000).signal, body: JSON.stringify({ dataUrl }) });
        lastErr = null; break;
      } catch (err: any) {
        lastErr = err;
        const st = err?.status;
        if (attempt === 1 || (st && st < 500 && st !== 429)) break;
        setUploadOk(L("⏳ Net slow — pic abar upload hocche, wait koro",
                      "⏳ Slow connection — uploading the photo again, please wait"));
        await new Promise(res => setTimeout(res, 2000));
      }
    }
    if (lastErr) {
      // King 2026-12-26: "server kaj na korleo photo upload hbe" —
      // server down (Render suspended) hole pic hariye jabe na: compressed
      // pic form-e + draft-e (localStorage) thake, server ashle Save-e
      // auto upload hoye product-e boshebe. Detail server cholle ashbe.
      const st = lastErr?.status;
      if ((!st || st >= 500 || st === 429) && dataUrl.startsWith("data:image/")) {
        if (append) setForm(f => f.images.includes(dataUrl) ? f : ({ ...f, images: [...f.images, dataUrl] }));
        setUploadOk(L("✅ Pic phone-e save hoise — server ekhon bondho, server ashle Save chaplei pic upload + product add hobe. Detail-o tokhon ashbe",
                      "✅ Photo saved on this phone — server is down now; when it is back, press Save and the photo uploads + product adds. Details will come then too"));
        return dataUrl;
      }
      throw lastErr;
    }
    const url = d?.url || d?.data?.url || (typeof d?.data === "string" ? d.data : "") || d?.imageUrl;
    if (!url) throw new Error(t("products.errNoImageUrl"));
    if (append) setForm(f => ({ ...f, images: [...f.images, url] }));
    setUploadOk(L(`\u2705 ${name} upload \u09b9\u09df\u09c7\u099b\u09c7 \u2014 \u098f\u0996\u09a8 Save/Update \u099a\u09be\u09aa\u09cb`, `\u2705 ${name} uploaded \u2014 now press Save/Update`));
    return url;
  }
  // Merge packet details from every pic: front gives name/gm/brand,
  // back gives ingredients/origin. Highest-confidence value wins,
  // longest description wins, tags union, price only with MRP evidence.
  function mergeAiDetails(list: any[]) {
    const ds = list.filter(Boolean);
    if (!ds.length) return null;
    const pick = (k: string) => ds.filter(d => d[k])
      .sort((a, b) => (b.confidence?.[k] ?? .5) - (a.confidence?.[k] ?? .5))[0]?.[k] || "";
    const desc = ds.map(d => d.description || "").sort((a, b) => b.length - a.length)[0] || "";
    const extra = ds.map(d => d.description || "").filter(x => x && x !== desc);
    const imported = ds.find(d => d.isImported === false && d.originEvidence)
      || ds.find(d => d.isImported === true && d.originEvidence);
    const priced = ds.find(d => d.suggestedPrice && d.priceEvidence);
    const confidence: any = {};
    for (const k of ["name","brand","category","packageSize","isImported","suggestedPrice"])
      confidence[k] = Math.max(0, ...ds.map(d => d.confidence?.[k] ?? 0));
    const merged: any = {
      name: pick("name"), brand: pick("brand"), category: pick("category"),
      subcategory: pick("subcategory"), variant: pick("variant"),
      packageSize: pick("packageSize"), unit: pick("unit") || "pcs",
      description: [desc, ...extra].filter(Boolean).join(" ").slice(0, 600),
      tags: Array.from(new Set(ds.flatMap(d => d.tags || []))).slice(0, 12),
      isImported: imported ? imported.isImported : null,
      originEvidence: imported?.originEvidence || "",
      suggestedPrice: priced?.suggestedPrice ?? null,
      priceEvidence: priced?.priceEvidence || "",
      confidence, uncertainFields: [] as string[],
    };
    if (merged.name && merged.packageSize && !merged.name.toLowerCase().includes(merged.packageSize.toLowerCase()))
      merged.name = `${merged.name} ${merged.packageSize}`;
    merged.uncertainFields = Object.entries(confidence)
      .filter(([k, v]: any) => v < 0.7 && merged[k === "suggestedPrice" ? "suggestedPrice" : k]).map(([k]) => k);
    return merged;
  }
  function refreshMergedDetails(photos: AiPhoto[]) {
    const merged = mergeAiDetails(photos.map(p => p.details));
    if (!merged) return;
    setAiDetails((cur: any) => {
      if (!cur || !aiDetailsEdited.current) return merged;
      // Staff already edited merged details: only fill blanks from new pics.
      const out = { ...merged, ...cur };
      for (const k of Object.keys(merged)) if (!cur[k] || (Array.isArray(cur[k]) && !cur[k].length)) out[k] = merged[k];
      return out;
    });
  }
  async function processAiQueue() {
    if (aiProcessing.current) return;
    aiProcessing.current = true;
    try {
      while (aiQueue.current.length) {
        const { id, file } = aiQueue.current.shift()!;
        const gen = aiGen.current;
        setUpload({ done: 0, total: aiQueue.current.length + 1, name: file.name });
        try {
          const original = await compressUpload(file, 1200, 450_000);
          if (gen !== aiGen.current) continue; // closed while reading
          setAiPhotos(ps => ps.map(p => p.id === id ? { ...p, original } : p));
          // King 2026-12-25: Nano Banana SERVER only. No phone canvas
          // fallback (it faked white bg on a room-bg crop). Raw server
          // pic corner-verified before padding; fail = honest ❌ +
          // Original selected, never a fake "white bg" label.
          const detailCb = (d: any) => {
            if (gen !== aiGen.current) return; // closed: do not refill form
            // King: "Image upload disi product details ashe nai" —
            // detail panel-e thaklei hobe na, form-e auto boshebe
            // (blank field only, typed data bodlabe na).
            if (d) applyPastedDetails(d);
            setAiPhotos(ps => {
              const next = ps.map(p => p.id === id && !p.details ? { ...p, details: d } : p);
              refreshMergedDetails(next); return next;
            });
          };
          const statusCb = (st: string) => { if (gen === aiGen.current) setAiPhotos(ps => ps.map(p => p.id === id ? { ...p, note: st } : p)); };
          const r = !AI_WHITE_BG_AUTO
            ? await aiCameraDetailOnly(original, statusCb, detailCb)
            : await aiCameraServer(original, async (dataUrl, strict) => {
            const d = await api("/api/admin/product-image/enhance", { method: "POST", signal: timeoutSignal(300_000).signal, body: JSON.stringify({ dataUrl, strict }) });
            return { dataUrl: d?.dataUrl || d?.data?.dataUrl || "", details: d?.details || null, provider: d?.provider, ms: d?.ms, reasons: d?.reasons };
          }, statusCb, detailCb);
          if (gen !== aiGen.current) continue; // closed while detail read
          if (r.details) {
            const filled = applyPastedDetails(r.details);
            setUploadOk(filled.length
              ? L(`✅ Detail form-e boshe geche (${filled.join(", ")}) — price check kore Use all / Save chapao`,
                  `✅ Details filled (${filled.join(", ")}) — check price, then Use all / Save`)
              : L("✅ Detail paisi, form-e age thekei likha ache — bodlai nai. Use all / Save chapao",
                  "✅ Details read, form was already filled — nothing overwritten. Use all / Save"));
          } else {
            setUploadOk(L("⚠ Pic ashse kintu detail pora jay nai — nam/price nije likho, tarpor Use all / Save",
                          "⚠ Photo added but details could not be read — type name/price, then Use all / Save"));
          }
          setAiPhotos(ps => {
            const next = ps.map(p => p.id === id
              ? { ...p, original, processed: r.processed, processedKind: (r as any).kind || "", error: "", note: r.note, busy: false,
                  details: r.details || p.details || null, choice: (r.processed ? "processed" : "original") as "processed" | "original" } : p);
            refreshMergedDetails(next); return next;
          });
        } catch (err: any) {
          if (gen === aiGen.current) setAiPhotos(ps => ps.map(p => p.id === id
            ? { ...p, busy: false, error: err?.message || "could not read photo" } : p));
        }
      }
    } finally { aiProcessing.current = false; setUpload(null); }
  }
  // King 2026-12-26: "Operator Upload / Gallery chole na" fixed by
  // direct form upload; then King: "Image upload disi product
  // details ashe nai" — gallery upload read NO detail, only AI
  // Camera/paste did. Gallery now uses the SAME upload + AI detail
  // auto-fill path as paste (queue, merge, blank-fields only).
  // King 2026-12-28 16:33 phone evidence: paste pic kaj kore, kintu
  // gallery/camera file-input pic "Photo was not added". Paste File is
  // born in JS memory; picker File in Android WebView is backed by the
  // chooser's content URI and can become unreadable once the input is
  // cleared / chooser returns, so compress/upload then fails on a dead
  // file. Fix: copy the bytes into memory FIRST, clear the input only
  // after the copy, process the copies.
  async function copyInputFiles(files: File[]): Promise<File[]> {
    return Promise.all(files.map(async f => {
      try {
        const buf = await f.arrayBuffer();
        return new File([buf], f.name || "photo.jpg",
          { type: f.type || "image/jpeg", lastModified: f.lastModified });
      } catch { return f; }
    }));
  }
  async function onGalleryFiles(files: File[] | FileList | null) {
    const all = Array.from(files || []);
    if (!all.length) return;
    if (all.length > 8) setUploadError(L("Ekbare sorbochcho 8ta pic", "Maximum 8 photos at a time"));
    await processPastedFiles(all.slice(0, 8));
  }

  // King 2026-12-26: "website theke pic copy kore Admin & Operator e
  // Paste korte parbo??" then "Pic 2nd, 3rd click korlam jai na.
  // Product paste korle detail asha kotha". Two root causes:
  // (1) Keyboard (Gboard) clipboard pic tap into the plain image-URL
  //     text input does nothing — a text input cannot receive a
  //     rich-content image. Fix: a contenteditable Paste box in the
  //     form; tap it, then tap the clipboard pic / long-press Paste /
  //     Ctrl+V — inserted img/file/link is captured and the box cleared.
  // (2) Pasted pics went through gallery upload only, no detail read.
  //     Fix: EVERY paste path (Paste button, paste event, Paste box,
  //     image link, manual Add link) uploads the pic AND reads packet
  //     detail (same visual-search as AI Camera detail-only, white bg
  //     OFF) and auto-fills blank form fields. Typed fields are never
  //     overwritten; detail fail = honest message, pic still added.
  const pasteHint = () => L(
    "Clipboard theke pic pora jay nai — niche Paste box-e tap kore keyboard clipboard theke pic select koro, ba website e pic long-press kore Copy image / Copy image link kore ekhane paste koro. Na hole Upload use koro.",
    "Could not read a photo from the clipboard — tap the Paste box below and pick the photo from the keyboard clipboard, or long-press the photo on the website, Copy image / Copy image link, then paste here. Otherwise use Upload.");
  function pastedFile(blob: Blob, i: number): File {
    const ext = (blob.type.split("/")[1] || "png").replace("jpeg", "jpg").replace(/[^a-z0-9]/gi, "") || "png";
    return new File([blob], `pasted-${Date.now()}-${i + 1}.${ext}`, { type: blob.type || "image/png" });
  }
  function imageUrlFromPaste(text: string, html: string): string {
    const fromHtml = html.match(/<img[^>]+src=["']([^"']+)["']/i)?.[1]?.replace(/&amp;/g, "&") || "";
    const plain = (text || "").trim().split(/\s+/)[0] || "";
    const u = /^https?:\/\//i.test(fromHtml) ? fromHtml : /^https?:\/\//i.test(plain) ? plain : "";
    return u;
  }
  // King: "Multiple paste system hole vlo hoie" — every img src in the
  // pasted HTML plus every https link in the text, deduped, max 8.
  function imageUrlsFromPaste(text: string, html: string): string[] {
    const out: string[] = [];
    const push = (u: string) => { const v = (u || "").replace(/&amp;/g, "&").trim();
      if (/^https?:\/\//i.test(v) && !out.includes(v) && out.length < 8) out.push(v); };
    for (const m of Array.from(String(html || "").matchAll(/<img[^>]+src=["']([^"']+)["']/gi))) push(m[1]);
    for (const m of Array.from(String(text || "").matchAll(/https?:\/\/[^\s"'<>]+/gi))) push(m[0]);
    return out;
  }
  // Auto-fill blank fields from read detail; never overwrite typed data.
  function applyPastedDetails(d: any): string[] {
    if (!d) return [];
    const norm = (s: any) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    const cat = cats.find((c: any) => [d.category, d.subcategory].some((want: any) => {
      const w = norm(want); if (!w) return false;
      const n = norm(c.name);
      return n === w || n.startsWith(w + " ") || w.startsWith(n + " ") || norm(c.slug) === w.replace(/ /g, " ");
    }));
    // King 2026-12-26 No.1 tea: detail brand "No.1" boshebe na —
    // parent Meghna Group (same rule as save). Without this the
    // brand select showed "No brand" even when detail was read.
    const parentBrand: Record<string,string> = {
      "no 1":"Meghna Group","no1":"Meghna Group","fresh":"Meghna Group",
      "meghna":"Meghna Group","bisk club":"Pran","mr noodles":"Pran",
      "mithai":"Pran","mama":"Pran","whiteplus":"Square","kool":"Square",
      "radhuni":"Square","ruchi":"Square","meril":"Square",
      "signal":"Unilever","vatika":"Dabur","bakeman s":"Akij","hi5":"Akij",
      "yummy":"Akij","funtastic":"Akij","happy bite":"IFAD","marks":"Abul Khair Group",
      "center fresh":"Perfetti Van Melle","mentos":"Perfetti Van Melle","kitkat":"Nestlé","belleame":"New Zealand Dairy",
    };
    const brandName = d.brand
      ? parentBrand[String(d.brand).trim().toLowerCase().replace(/[^a-z0-9]+/g," ").trim()] || String(d.brand).trim()
      : "";
    const brandHit = brands.find((b: any) => String(b.name || "").toLowerCase() === brandName.toLowerCase());
    const want: [keyof FormState, any, string][] = [
      ["name", d.name, "name"],
      ["brand", brandName ? (brandHit ? idOf(brandHit) : brandName) : "", "brand"],
      ["packageSize", d.packageSize, "package size"],
      ["unit", d.unit, "unit"],
      ["description", d.description, "description"],
      ["tags", Array.isArray(d.tags) && d.tags.length ? d.tags.join(", ") : "", "tags"],
      ["price", d.suggestedPrice ? String(d.suggestedPrice) : "", "price"],
    ];
    const blank = (f: FormState, k: keyof FormState) =>
      !(f as any)[k] || (k === "unit" && f.unit === "pcs");
    const filled = want.filter(([k, v]) => v && blank(form, k)).map(([, , label]) => label);
    if (cat && (!form.category || (cats[0] && form.category === idOf(cats[0])))) filled.push("category");
    setForm(f => {
      const patch: Partial<FormState> = {};
      for (const [k, v] of want) if (v && blank(f, k)) (patch as any)[k] = v;
      if (cat && (!f.category || (cats[0] && f.category === idOf(cats[0])))) patch.category = idOf(cat);
      if (d.isImported === true && !f.isImported) patch.isImported = true;
      return { ...f, ...patch };
    });
    return filled;
  }
  // Multiple paste: pics pasted one after another while a batch is
  // uploading/detail-reading are QUEUED (max 16 waiting), never dropped.
  async function processPastedFiles(files: File[]) {
    const incoming0 = files.filter(f => !f.type || f.type.startsWith("image/") ||
      /\.(png|jpe?g|webp|gif|bmp|avif|heic|heif)$/i.test(f.name || ""));
    if (!incoming0.length) { setUploadError(pasteHint()); return; }
    // Clipboard/picker File can die after chooser closes — copy bytes now.
    const incoming = await copyInputFiles(incoming0);
    pasteQueue.current.push(...incoming.slice(0, Math.max(0, 16 - pasteQueue.current.length)));
    if (galleryBusy.current) {
      setUploadOk(L(`⏳ ${pasteQueue.current.length}ta pic line-e ache — ager gula shesh hole auto add + detail ashbe`,
                    `⏳ ${pasteQueue.current.length} photo(s) queued — auto add + details after the current batch`));
      // King 2026-12-28: Operator multiple paste jai, Admin-e jai na.
      // Watchdog: queued pics must drain even if a busy flag / batch
      // error ever strands them — retry until the queue is empty.
      setTimeout(() => { void drainPasteQueue(); }, 1000);
      return;
    }
    await drainPasteQueue();
  }
  async function drainPasteQueue() {
    if (galleryBusy.current) {
      if (pasteQueue.current.length)
        setTimeout(() => { void drainPasteQueue(); }, 1000);
      return;
    }
    try {
      while (pasteQueue.current.length) {
        const list = pasteQueue.current.splice(0, 8);
        await processPastedBatch(list);
      }
    } finally {
      galleryBusy.current = false;
      if (pasteQueue.current.length)
        setTimeout(() => { void drainPasteQueue(); }, 0);
    }
  }
  async function processPastedBatch(list: File[]) {
    if (!list.length) return;
    galleryBusy.current = true;
    const genAtStart = saveGen.current;
    setUploadError("");
    setUploadOk(L("⏳ Pic upload + detail portese…", "⏳ Uploading photo + reading details…"));
    const detailsList: any[] = [];
    let added = 0;
    let lastErr: any = null;
    const addedUrls: string[] = [];
    const detailSources: string[] = [];
    try {
      for (let i = 0; i < list.length; i++) {
        const file = list[i];
        setUpload({ done: i, total: list.length, name: file.name });
        let dataUrl = "";
        try {
          dataUrl = await compressUpload(file, 1200, 450_000);
          // Attach FIRST so Images count updates immediately even if
          // upload/detail hangs or fails (King Images (0) screenshot).
          setForm(f => f.images.includes(dataUrl) ? f : ({ ...f, images: [...f.images, dataUrl] }));
          const addedUrl = await uploadChosen(file.name, dataUrl, false);
          if (addedUrl && addedUrl !== dataUrl)
            setForm(f => ({ ...f, images: f.images.map(u => u === dataUrl ? addedUrl : u) }));
          if (addedUrl) addedUrls.push(addedUrl);
          added++;
          if (detailSources.length < 2) detailSources.push(dataUrl);
        } catch (err: any) {
          lastErr = err;
          // Attach-first: a readable pic must land in Images even when
          // compress/upload fails — Save uploads the kept data URL
          // later. Losing the pic + generic error is what King saw.
          let keep = dataUrl;
          if (!keep) { // readable pic must attach at any size (King Admin paste fail)
            keep = await new Promise<string>(resolve => {
              const r = new FileReader();
              r.onload = () => resolve(String(r.result || ""));
              r.onerror = () => resolve("");
              r.readAsDataURL(file);
            }).catch(() => "");
            if (keep && !keep.startsWith("data:image/")) keep = "";
          }
          if (keep) {
            setForm(f => f.images.includes(keep) ? f : ({ ...f, images: [...f.images, keep] }));
            addedUrls.push(keep);
            added++;
            if (detailSources.length < 2) detailSources.push(keep);
          } else {
            setUploadError(err?.message || L("Pic upload hoyni — abar try koro", "Photo upload failed — try again"));
          }
        }
      }
      // King 2026-12-26 No.1 tea detail faka: 4ta detail read parallel
      // chalale 6/min rate limit nijei sesh hoye 429 asto, ar ekbar
      // fail hole retry chilo na. Ekhon sequential, max 2 pic
      // (front+back), prottek read-e retry ache (readProductDetails).
      for (const src of detailSources) {
        setUploadOk(L("⏳ Pic add hoise — detail portese… Add chapba na, ektu wait koro",
                      "⏳ Photo added — reading details… don't press Add yet, please wait"));
        const d = await readProductDetails(src, (n, sec) =>
          setUploadOk(L(`⏳ Detail ekbar hoyni — ${sec}s pore abar try hocche (${n}/3), wait koro`,
                        `⏳ Detail read failed once — retrying in ${sec}s (${n}/3), please wait`))).catch(() => null);
        if (d) detailsList.push(d);
        // Front pic-e name+package paile 2nd read quota khabe na.
        if (detailsList.some(x => x?.name && x?.packageSize)) break;
      }
    } finally { setUpload(null); galleryBusy.current = false; }
    if (!added || !addedUrls.length) {
      setUploadOk("");
      const why = String(lastErr?.message || lastErr || "pic pora jay nai").slice(0, 140);
      setUploadError(L(`Pic add hoyni${why ? ` (${why})` : ""} — abar Upload theke pic dao`,
                       `Photo was not added${why ? ` (${why})` : ""} — please add it again from Upload`));
      return;
    }
    if (saveGen.current !== genAtStart) return; // product already saved while detail was reading
    // King 2026-12-28 screenshot: green success but Images (0). Verify
    // every uploaded pic is really in form.images; re-attach missing
    // ones before claiming success. Count in message = real count.
    setForm(f => {
      const missing = addedUrls.filter(u => !f.images.includes(u));
      return missing.length ? { ...f, images: [...f.images, ...missing] } : f;
    });
    const merged = mergeAiDetails(detailsList);
    if (merged) {
      setAiDetails(merged);
      const filled = applyPastedDetails(merged);
      setUploadOk(filled.length
        ? L(`✅ ${addedUrls.length}ta pic add + detail form-e boshe geche (${filled.join(", ")}) — price check kore Save/Add chapao`,
            `✅ ${addedUrls.length} photo(s) added + details filled (${filled.join(", ")}) — check price, then Save/Add`)
        : L("✅ Pic add hoise, detail paisi kintu form-e age thekei likha ache — tai bodlai nai. Check kore Save chapao",
            "✅ Photo added, details read but the form was already filled — nothing overwritten. Check, then Save"));
    } else {
      setUploadOk(L("✅ Pic add hoise — kintu detail pora jay nai, nam/price nije likhe Save chapao",
                    "✅ Photo added — but details could not be read, type name/price yourself, then Save"));
    }
  }
  async function processPastedUrl(url: string) { await processPastedUrls([url]); }
  // Multiple pasted links: fetch every pic, one batch upload + AI
  // detail merge; blocked links fall back to link-in-form, honest msg.
  async function processPastedUrls(urls: string[]) {
    const list = urls.filter((u, i) => urls.indexOf(u) === i).slice(0, 8);
    if (!list.length) return;
    setUploadError("");
    setUploadOk(L(`⏳ ${list.length}ta link theke pic + detail portese…`, `⏳ Reading ${list.length} photo(s) + details from link(s)…`));
    const files: File[] = []; const failed: string[] = [];
    for (const url of list) {
      let got = false;
      // Same-origin Next image optimizer fetches the external pic
      // server-side, so CORS/CSP do not block the detail read.
      for (const src of [`/_next/image?url=${encodeURIComponent(url)}&w=1080&q=75`, url]) {
        try {
          const r = await fetch(src);
          if (!r.ok) continue;
          const blob = await r.blob();
          if (!blob.type.startsWith("image/")) continue;
          files.push(pastedFile(blob, files.length)); got = true; break;
        } catch { /* try next / fallback below */ }
      }
      if (!got) failed.push(url);
    }
    if (files.length) await processPastedFiles(files);
    const imageLike = failed.filter(u => /\.(png|jpe?g|webp|gif|avif)($|\?)/i.test(u) || u.includes("/api/images/"));
    if (imageLike.length) {
      setForm(f => ({ ...f, images: [...f.images, ...imageLike.filter(u => !f.images.includes(u))] }));
      if (!files.length) setUploadOk(L("✅ Pic link add hoise — link theke detail pora jay nai (website block kore), nam/price nije likho. Detail chaile pic copy kore Paste box-e dao",
                    "✅ Photo link added — details could not be read from the link (website blocks it), type name/price yourself. For auto details, copy the photo into the Paste box"));
    } else if (failed.length && !files.length) {
      setImageUrl(failed[0]);
      setUploadError(L("Ei link ta pic er link mone hocche na — pic long-press kore Copy image link koro, ba Paste box-e pic dao",
                       "This does not look like a photo link — long-press the photo, Copy image link, or put the photo in the Paste box"));
    }
  }
  // Paste box inserted <img src=data:/blob:/https:> -> File.
  async function fileFromImageSrc(src: string): Promise<File | null> {
    try {
      if (src.startsWith("data:")) {
        // King 2026-12-29 paste fail app+web: CSP connect-src has no
        // data:/blob:, so fetch(dataUrl) is BLOCKED — native keyboard
        // paste + Paste button pic died here silently. Decode manually.
        const m = src.match(/^data:([^;,]+)?(;base64)?,([\s\S]*)$/);
        if (!m) return null;
        const type = m[1] || "image/png";
        if (!type.startsWith("image/")) return null;
        const bin = m[2] ? atob(m[3]) : decodeURIComponent(m[3]);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        return pastedFile(new Blob([bytes], { type }), 0);
      }
      if (src.startsWith("blob:")) {
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
          const i = new Image(); i.onload = () => resolve(i); i.onerror = reject; i.src = src;
        });
        const scale = Math.min(1, 1400 / Math.max(img.naturalWidth, img.naturalHeight));
        const c = document.createElement("canvas");
        c.width = Math.max(1, Math.round(img.naturalWidth * scale));
        c.height = Math.max(1, Math.round(img.naturalHeight * scale));
        const cx = c.getContext("2d"); if (!cx) return null;
        cx.fillStyle = "#ffffff"; cx.fillRect(0, 0, c.width, c.height);
        cx.drawImage(img, 0, 0, c.width, c.height);
        const blob = await new Promise<Blob | null>(res => c.toBlob(res, "image/jpeg", 0.85));
        return blob ? pastedFile(blob, 0) : null;
      }
    } catch { return null; }
    return null;
  }
  function handlePasteData(dt: DataTransfer | null): boolean {
    if (!dt) return false;
    // Multiple paste: dt.files AND dt.items can each carry pics
    // (Admin app dropped some) — merge both, dedupe same pic once.
    const seen = new Set<string>();
    const itemFiles = [
      ...Array.from(dt.files || []).filter(f => f.type.startsWith("image/")),
      ...(Array.from(dt.items || []).filter(i => i.type.startsWith("image/"))
          .map(i => i.getAsFile()).filter(Boolean) as File[]),
    ].filter(f => {
      const k = `${f.type}:${f.size}:${f.name || ""}`;
      if (seen.has(k)) return false;
      seen.add(k); return true;
    });
    if (itemFiles.length) {
      processPastedFiles(itemFiles.map((f, i) => f.name ? f : pastedFile(f, i)));
      return true;
    }
    const urls = imageUrlsFromPaste(dt.getData("text/plain"), dt.getData("text/html"));
    if (urls.length) { processPastedUrls(urls); return true; }
    return false;
  }
  // Paste box: keyboard clipboard pic tap inserts an <img> here
  // (rich content), long-press Paste / Ctrl+V fires paste with file.
  function onPasteBoxPaste(e: any) {
    e.stopPropagation();
    if (handlePasteData(e.clipboardData)) {
      e.preventDefault();
      if (e.currentTarget) e.currentTarget.innerHTML = "";
    }
  }
  async function onPasteBoxInput(e: any) {
    const el = e.currentTarget as HTMLElement;
    const srcs = Array.from(el.querySelectorAll?.("img") || [])
      .map((img: any) => img.getAttribute?.("src") || "").filter(Boolean).slice(0, 8);
    if (srcs.length) {
      el.innerHTML = "";
      const urls = srcs.filter((x: string) => /^https?:\/\//i.test(x));
      const files: File[] = [];
      for (const src of srcs.filter((x: string) => !/^https?:\/\//i.test(x))) {
        const f = await fileFromImageSrc(src);
        if (f) files.push(f);
      }
      if (files.length) processPastedFiles(files);
      if (urls.length) processPastedUrls(urls);
      if (!files.length && !urls.length) setUploadError(pasteHint());
      return;
    }
    const text = (el.innerText || "").trim();
    const urls = imageUrlsFromPaste(text, "").filter(u =>
      /\.(png|jpe?g|webp|gif|avif)($|\?)/i.test(u) || u.includes("/api/images/") || u.length >= 40);
    if (urls.length) { el.innerHTML = ""; processPastedUrls(urls); }
  }
  function onPasteBoxDrop(e: any) {
    e.preventDefault(); e.stopPropagation();
    if (!handlePasteData(e.dataTransfer)) setUploadError(pasteHint());
  }
  // Image-URL box: paste pic/link here also auto-reads detail.
  function onUrlPaste(e: any) {
    e.stopPropagation();
    if (handlePasteData(e.clipboardData)) { e.preventDefault(); setImageUrl(""); }
  }
  async function onPastePic() {
    setUploadError(""); setUploadOk("");
    try {
      // King 2026-12-26: inside the app WebView navigator.clipboard
      // is blocked — read the system clipboard via the native bridge.
      // King 2026-12-28: Operator multiple paste jai, Admin-e jai na.
      // Native bridge returns ONE pic — never stop there. Collect
      // native + every clipboard.read item, dedupe, process ALL.
      const collected: File[] = [];
      const seenPic = new Set<string>();
      const collect = (f: File | null) => {
        if (!f) return;
        const k = `${f.type}:${f.size}`;
        if (seenPic.has(k)) return;
        seenPic.add(k); collected.push(f);
      };
      const nativeData = (window as any).FirozaNative?.readClipboardImage?.();
      if (typeof nativeData === "string" && nativeData.startsWith("data:image/"))
        collect(await fileFromImageSrc(nativeData));
      const clip: any = navigator.clipboard;
      if (clip?.read) {
        const items = await clip.read().catch(() => []);
        for (const item of items || []) {
          // One format per clipboard item — same pic in png+jpeg is
          // ONE pic, not two. Multiple items = multiple pics.
          const type = (item.types || []).find((t: string) => String(t).startsWith("image/"));
          if (type) {
            const blob = await item.getType(type).catch(() => null);
            if (blob) collect(pastedFile(blob, collected.length));
          } else if ((item.types || []).includes("text/html")) {
            const html = await item.getType("text/html").then((b: Blob) => b.text()).catch(() => "");
            for (const u of imageUrlsFromPaste("", html)) {
              const f = u.startsWith("data:") ? await fileFromImageSrc(u) : null;
              if (f) collect(f);
            }
          }
        }
      }
      if (collected.length) { await processPastedFiles(collected); return; }
      const text = clip?.readText ? await clip.readText().catch(() => "") : "";
      const urls = imageUrlsFromPaste(text, "");
      if (urls.length) { await processPastedUrls(urls); return; }
      setUploadError(pasteHint());
    } catch {
      setUploadError(pasteHint());
    }
  }
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      // Paste box / URL box handle their own paste (no double add).
      if (target?.closest?.("[data-paste-box], [data-paste-url]")) return;
      const dt = e.clipboardData;
      if (!dt) return;
      const files = Array.from(dt.files || []).filter(f => f.type.startsWith("image/"));
      if (files.length || Array.from(dt.items || []).some(i => i.type.startsWith("image/"))) {
        e.preventDefault();
        handlePasteData(dt);
        return;
      }
      const editable = !!target?.closest?.("input, textarea, select, [contenteditable='true']");
      if (editable) return; // normal text paste in fields stays untouched
      if (handlePasteData(dt)) e.preventDefault();
    };
    window.addEventListener("paste", onPaste);
    // King 2026-12-26: keyboard (Gboard) clipboard pic tap in the app
    // arrives natively (rich content / commitContent) as this event —
    // stock WebView could not receive it at all. Same upload + AI
    // detail path as every other paste. Pending queue covers a paste
    // made before this page mounted.
    const onNativePaste = (e: any) => {
      const dataUrl = e?.detail?.dataUrl;
      if (typeof dataUrl !== "string" || !dataUrl.startsWith("data:image/")) return;
      const pending = (window as any).__firozaPendingPaste;
      if (Array.isArray(pending)) {
        const i = pending.indexOf(dataUrl);
        if (i >= 0) pending.splice(i, 1);
      }
      fileFromImageSrc(dataUrl).then(f => { if (f) processPastedFiles([f]); });
    };
    window.addEventListener("firoza-paste-image", onNativePaste);
    const pendingPaste = (window as any).__firozaPendingPaste;
    if (Array.isArray(pendingPaste) && pendingPaste.length) {
      pendingPaste.splice(0).forEach((dataUrl: string) =>
        onNativePaste({ detail: { dataUrl } }));
    }
    return () => {
      window.removeEventListener("paste", onPaste);
      window.removeEventListener("firoza-paste-image", onNativePaste);
    };
  });
  async function onFiles(files: File[] | FileList | null) {
    if (!files || files.length === 0) return;
    const sides = ["Front", "Back", "Side"];
    const room = Math.max(0, 12 - aiPhotos.length);
    const added: AiPhoto[] = Array.from(files).slice(0, Math.min(8, room)).map((file, i) => ({
      id: `ai-${Date.now()}-${++aiSeq.current}`, name: file.name,
      side: sides[aiPhotos.length + i] || "Other",
      original: "", processed: "", error: "", busy: true, details: null,
      choice: "original" as const,
    }));
    setUploadError(files.length > added.length ? L("Ekbare sorbochcho 8ta pic", "Maximum 8 photos at a time") : ""); setUploadOk("");
    setAiPhotos(ps => [...ps, ...added].slice(0, 12));
    if (!aiCoverId && added[0]) setAiCoverId(added[0].id);
    aiQueue.current.push(...added.map((p, i) => ({ id: p.id, file: Array.from(files)[i] })));
    processAiQueue();
  }
  function moveAiPhoto(id: string, dir: -1 | 1) {
    setAiPhotos(ps => {
      const i = ps.findIndex(p => p.id === id), j = i + dir;
      if (i < 0 || j < 0 || j >= ps.length) return ps;
      const next = [...ps]; [next[i], next[j]] = [next[j], next[i]]; return next;
    });
  }
  function removeAiPhoto(id: string) {
    aiQueue.current = aiQueue.current.filter(q => q.id !== id);
    setAiPhotos(ps => { const next = ps.filter(p => p.id !== id); refreshMergedDetails(next); return next; });
    if (aiCoverId === id) setAiCoverId("");
  }

  // King: AI Camera-te Back/close chilo na — close korle queue+pic+detail
  // clear, choloman detail form-e fire ashbe na (aiGen guard).
  function closeAiCamera() {
    aiGen.current++;
    aiQueue.current = [];
    setAiPhotos([]); setAiDetails(null); setAiCoverId("");
    aiDetailsEdited.current = false;
  }

  // AI Camera read packet: fill form from editable merged details.
  // Manually typed fields are never overwritten without confirm.
  function applyAiDetails(dArg?: any) {
    const d = dArg || aiDetails; if (!d) return;
    const norm = (s: any) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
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
  // Use all: upload every chosen pic (white-bg or original per pic),
  // cover first, then merged details fill the form. Gallery auto-slides.
  async function uploadReadyAiPhotos(): Promise<string[]> {
    const ready = aiPhotos.filter(p => !p.busy && (p.choice === "processed" ? p.processed : p.original));
    const ordered = [...ready].sort((a, b) =>
      (a.id === aiCoverId ? -1 : 0) - (b.id === aiCoverId ? -1 : 0));
    const urls: string[] = [];
    for (let i = 0; i < ordered.length; i++) { const p = ordered[i];
      setUpload({ done: i, total: ordered.length, name: p.name });
      urls.push(await uploadChosen(p.name, p.choice === "processed" ? p.processed : p.original, false));
    }
    return urls;
  }
  async function useAllAiPhotos() {
    const ready = aiPhotos.filter(p => !p.busy && (p.choice === "processed" ? p.processed : p.original));
    if (!ready.length || aiPhotos.some(p => p.busy) || aiUploading.current) return;
    aiUploading.current = true;
    try {
      const urls = await uploadReadyAiPhotos();
      setForm(f => ({ ...f, images: aiCoverId
        ? [urls[0], ...f.images, ...urls.slice(1)]
        : [...f.images, ...urls] }));
      applyAiDetails();
      setAiPhotos([]); setAiDetails(null); setAiCoverId(""); aiDetailsEdited.current = false;
      setUploadOk(L(`\u2705 ${urls.length}ta pic add hoise \u2014 gallery auto-slide hobe, Save chapao`,
                    `\u2705 ${urls.length} photos added \u2014 gallery will auto-slide, press Save`));
    } catch (err: any) {
      setUploadError(err?.message || "upload failed");
    } finally { aiUploading.current = false; setUpload(null); }
  }

  function addImageUrl() {
    const u = imageUrl.trim();
    if (!u) return;
    if (!/^https?:\/\//i.test(u)) { setUploadError(L("ছবির লিংক http:// বা https:// দিয়ে শুরু হতে হবে", "Image link must start with http:// or https://")); return; }
    setImageUrl("");
    // King: "Product paste korle detail asha kotha" — link Add korleo
    // pic upload + detail auto-fill hobe, sudhu link boshe thakbe na.
    processPastedUrl(u);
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
        <form ref={formRef} noValidate onSubmit={save} data-pwa-update-block={form.name || form.images.length || aiPhotos.length || upload ? "1" : undefined} className="bg-white rounded-3xl shadow-sm p-4 sm:p-5 mb-5 scroll-mt-[128px] lg:scroll-mt-6">
          <div className="flex flex-wrap items-center gap-2 mb-4">
            <h2 className="font-black text-lg min-w-0 break-words">
              {editingId ? <><Pencil size={18} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" />{t("products.editTitle", { name: form.name || t("products.editFallback") })}</> : <><Plus size={18} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" />{t("products.addNew")}</>}
            </h2>
            <VoiceProduct items={items} cats={cats} brands={brands} onFill={applyVoiceProduct} onPriceUpdate={voicePriceUpdate} />
            {editingId && (
              <button type="button" onClick={cancelEdit}
                className="ml-auto shrink-0 whitespace-nowrap flex min-h-[40px] items-center gap-1 text-sm font-bold text-red-600 bg-red-50 px-4 py-1.5 rounded-full">
                <X size={15} /> {t("products.cancelEdit")}
              </button>
            )}
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 [&>*]:min-w-0">
            <div className="sm:col-span-2">
              <label className={label} htmlFor="product-name">{t("products.name")}</label>
              <input id="product-name" aria-label={t("products.name")} required placeholder={t("products.namePlaceholder")} value={form.name}
                onChange={e => set({ name: e.target.value })} className={input} />
            </div>
            <div>
              <label className={label} htmlFor="product-category">{t("products.category")}</label>
              <select id="product-category" aria-label={t("products.category")} required value={form.category} onChange={e => set({ category: e.target.value })} className={input}>
                <option value="">{t("products.chooseCategory")}</option>
                {cats.map(c => <option key={idOf(c)} value={idOf(c)}>{c.name}</option>)}
              </select>
            </div>
            <div>
              <label className={label} htmlFor="product-brand">{t("products.brand")}</label>
              <select id="product-brand" aria-label={t("products.brand")} value={form.brand} onChange={e => set({ brand: e.target.value })} className={input}>
                <option value="">{t("products.noBrand")}</option>
                {brandOptions.map(b => <option key={idOf(b)} value={idOf(b)}>{b.name}</option>)}
              </select>
            </div>

            <div>
              <label className={label} htmlFor="product-price">{t("products.price")}</label>
              <input id="product-price" aria-label={t("products.price")} required type="number" min="0" step="any" placeholder={t("products.pricePlaceholder")} value={form.price}
                onChange={e => set({ price: e.target.value })} className={input} />
            </div>
            <div>
              <label className={label} htmlFor="product-discountPrice">{t("products.discountPrice")}</label>
              <input id="product-discountPrice" aria-label={t("products.discountPrice")} type="number" min="0" step="any" placeholder={t("products.discountPlaceholder")} value={form.discountPrice}
                onChange={e => set({ discountPrice: e.target.value })} className={input} />
            </div>
            {!isOperator() && <div>
              <label className={label} htmlFor="product-purchasePrice">{t("products.purchasePrice")}</label>
              <input id="product-purchasePrice" aria-label={t("products.purchasePrice")} type="number" min="0" step="any" placeholder={t("products.purchasePlaceholder")} value={form.purchasePrice}
                onChange={e => set({ purchasePrice: e.target.value })} className={input} />
            </div>}
            <div>
              <label className={label} htmlFor="product-physicalStock">{t("products.physicalStock")}</label>
              <input id="product-physicalStock" aria-label={t("products.physicalStock")} type="number" min="0" placeholder={t("products.stockPlaceholder")} value={form.physicalStock}
                onChange={e => set({ physicalStock: e.target.value })} className={input} />
            </div>

            <div>
              <label className={label} htmlFor="product-lowStockThreshold">{t("products.lowStockThreshold")}</label>
              <input id="product-lowStockThreshold" aria-label={t("products.lowStockThreshold")} type="number" min="0" placeholder="5" value={form.lowStockThreshold}
                onChange={e => set({ lowStockThreshold: e.target.value })} className={input} />
            </div>
            <div>
              <label className={label} htmlFor="product-packageSize">{t("products.packageSize")}</label>
              <input id="product-packageSize" aria-label={t("products.packageSize")} placeholder={t("products.packagePlaceholder")} value={form.packageSize}
                onChange={e => set({ packageSize: e.target.value })} className={input} />
            </div>
            <div>
              <label className={label} htmlFor="product-unit">{t("products.unit")}</label>
              <input id="product-unit" aria-label={t("products.unit")} placeholder={t("products.unitPlaceholder")} value={form.unit}
                onChange={e => set({ unit: e.target.value })} className={input} />
            </div>
            <div>
              <label className={label} htmlFor="product-sku">{t("products.sku")}</label>
              <input id="product-sku" aria-label={t("products.sku")} placeholder="SKU" value={form.sku}
                onChange={e => set({ sku: e.target.value })} className={input} />
            </div>

            <div>
              <label className={label} htmlFor="product-barcode">{t("products.barcode")}</label>
              <input id="product-barcode" aria-label={t("products.barcode")} placeholder={t("products.barcode")} value={form.barcode}
                onChange={e => set({ barcode: e.target.value })} className={input} />
              <button type="button" onClick={() => setScanBarcode(v => !v)}
                className="mt-2 border-2 border-purple-300 text-purple-700 rounded-full px-4 min-h-11 font-bold">
                {lang === "en" ? "Scan barcode / QR" : "বারকোড / QR স্ক্যান করুন"}</button>
              {scanBarcode && <CodeScanner lang={lang} kind="barcode"
                onCode={(raw) => { set({ barcode: raw.replace(/[\s-]+/g, "").slice(0, 60) }); setScanBarcode(false); }} />}
            </div>
            <div className="sm:col-span-2">
              <label className={label} htmlFor="product-tags">{t("products.tags")}</label>
              <input id="product-tags" aria-label={t("products.tags")} placeholder={t("products.tagsPlaceholder")} value={form.tags}
                onChange={e => set({ tags: e.target.value })} className={input} />
            </div>
            <div>
              <label className={label} htmlFor="product-description">{t("products.description")}</label>
              <input id="product-description" aria-label={t("products.description")} placeholder={t("products.description")} value={form.description}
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
            <p className={label}>{t("products.images", { count: form.images.length })} <span className="text-red-600" aria-hidden="true">*</span></p>
            {form.images.length > 0 && (
              <div className="flex flex-wrap gap-3 mb-3">
                {form.images.map((src, i) => (
                  <div key={src + i} className="relative w-24">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img decoding="async" loading="lazy" src={optimizedImage(src, 320)} alt="" className="w-24 h-24 object-cover rounded-2xl border bg-purple-50" />
                    {i === 0 && (
                      <span className="absolute top-1 left-1 bg-purple-600 text-white text-[11px] font-black px-2 py-0.5 rounded-full">{t("products.main")}</span>
                    )}
                    <button type="button" aria-label={t("products.removeImage")}
                      onClick={() => setForm(f => ({ ...f, images: f.images.filter((_, j) => j !== i) }))}
                      className="absolute -top-2 -right-2 grid h-9 w-9 place-items-center bg-red-600 text-white rounded-full shadow">
                      <X size={16} aria-hidden="true" />
                    </button>
                    <div className="flex gap-1 mt-1">
                      <button type="button" aria-label={L("ছবি বামে সরান", "Move image left")} disabled={i === 0}
                        onClick={() => setForm(f => { const next=[...f.images]; [next[i-1],next[i]]=[next[i],next[i-1]]; return {...f,images:next}; })}
                        className="flex-1 min-h-[36px] bg-slate-100 rounded-full py-1 text-xs font-black disabled:opacity-30">←</button>
                      <button type="button" aria-label={L("ছবি ডানে সরান", "Move image right")} disabled={i === form.images.length - 1}
                        onClick={() => setForm(f => { const next=[...f.images]; [next[i+1],next[i]]=[next[i],next[i+1]]; return {...f,images:next}; })}
                        className="flex-1 min-h-[36px] bg-slate-100 rounded-full py-1 text-xs font-black disabled:opacity-30">→</button>
                    </div>
                    {i !== 0 && (
                      <button type="button" title={t("products.makeMainTitle")}
                        onClick={() => setForm(f => ({ ...f, images: [f.images[i], ...f.images.filter((_, j) => j !== i)] }))}
                        className="mt-1 w-full flex min-h-[36px] items-center justify-center gap-1 text-xs font-bold text-purple-700 bg-purple-50 rounded-full py-1">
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
                {/* King 2026-12-28: label, not button — native file chooser
                    khule hydration-er ageo; button onClick JS load na hole
                    dead thakto ("AI camera on hoie na"). */}
                <label htmlFor="firoza-gallery-input" tabIndex={0} role="button"
                  onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); fileRef.current?.click(); } }}
                  className="flex min-w-0 cursor-pointer items-center gap-1.5 grad text-white font-black rounded-xl px-2 py-3 justify-center text-sm">
                  <Upload size={18} className="shrink-0" /> <span className="truncate">{upload ? t("products.uploading") : (t("products.uploadImage") === "Upload images" ? "Upload" : "\u0986\u09aa\u09b2\u09cb\u09a1")}</span>
                </label>
                <input id="firoza-gallery-input" ref={fileRef} type="file" accept="image/*" multiple className="sr-only absolute opacity-0 pointer-events-none" aria-hidden="true" tabIndex={-1}
                  onChange={async e => { const f = await copyInputFiles(Array.from(e.target.files || [])); e.target.value = ""; onGalleryFiles(f); }} />
                {/* King: product photo straight from phone camera */}
                <label htmlFor="firoza-ai-camera-input" tabIndex={0} role="button" onClick={() => preloadAiModel()}
                  onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); cameraRef.current?.click(); } }}
                  className="flex min-w-0 cursor-pointer items-center gap-1.5 bg-emerald-700 text-white font-black rounded-xl px-2 py-3 justify-center text-sm">
                  <Camera size={18} className="shrink-0" /> <span className="truncate">{upload ? t("products.uploading") : "AI Camera"}</span>
                </label>
                <input id="firoza-ai-camera-input" ref={cameraRef} type="file" accept="image/*" capture="environment" className="sr-only absolute opacity-0 pointer-events-none" aria-hidden="true" tabIndex={-1}
                  onChange={async e => { const f = await copyInputFiles(Array.from(e.target.files || [])); e.target.value = ""; onFiles(f); }} />
                </div>

                <button type="button" onClick={onPastePic}
                  className="mt-2 flex w-full min-w-0 items-center gap-1.5 bg-sky-700 text-white font-black rounded-xl px-2 py-3 justify-center text-sm">
                  <ImagePlus size={18} className="shrink-0" /> <span className="truncate">{L("Paste pic (onek gulao hobe)", "Paste photos (multiple OK)")}</span>
                </button>
                <p className="text-[11px] text-slate-500 mt-1">{L("Website theke pic copy kore Paste chapao — browser e Ctrl+V o cholbe.", "Copy a photo from a website, then press Paste — Ctrl+V works in a browser too.")}</p>
                <p className="text-[11px] font-bold text-sky-700 mt-2">{L("Keyboard clipboard pic: niche box-e tap kore ekta ekta kore onek pic select koro — sob add hobe, detail auto ashbe ↓", "Keyboard clipboard: tap the box below and pick photos one by one — all are added, details auto-fill ↓")}</p>
                <div data-paste-box="1" contentEditable suppressContentEditableWarning role="textbox"
                  aria-label={L("Paste box — ekhane pic paste koro", "Paste box — paste photo here")}
                  onPaste={onPasteBoxPaste} onInput={onPasteBoxInput}
                  onDragOver={e => e.preventDefault()} onDrop={onPasteBoxDrop}
                  className="mt-1 min-h-[48px] rounded-xl border-2 border-dashed border-sky-300 bg-sky-50 px-3 py-3 text-sm font-bold text-sky-800 outline-none focus:border-sky-500" />
                {upload && (
                  <div className="mt-2">
                    <div role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((upload.done / upload.total) * 100)} className="h-2.5 bg-purple-50 rounded-full overflow-hidden">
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
                        <span className="absolute inset-x-1 bottom-1 bg-purple-600 text-white text-[11px] font-black px-2 py-0.5 rounded-full text-center">{t("products.uploading")}</span>
                      </div>
                    ))}
                  </div>
                )}
                {aiPhotos.length > 0 && (
                  <div className="mt-3 border-2 border-purple-200 rounded-2xl p-3 bg-purple-50/60">
                    <div className="flex items-center gap-2 mb-1"><p className="font-black text-sm">AI Camera — {aiPhotos.length} {L("ta pic", "photos")}</p><button type="button" onClick={closeAiCamera} className="ml-auto inline-flex min-h-[40px] items-center bg-white border border-red-200 text-red-600 rounded-full px-4 py-1.5 text-xs font-black">← {L("Back / Bondho", "Back / Close")}</button></div>
                    <p className="text-xs text-slate-500 mb-2">{AI_WHITE_BG_AUTO ? L("Front/back/side — prottekta white bg + high scale. Order sajao, cover select koro, tarpor Use all.", "Front/back/side — each white bg + high scale. Reorder, set cover, then Use all.") : L("Front/back/side — product detail porbe, original pic use hobe (white bg OFF). Order sajao, cover select koro, tarpor Use all.", "Front/back/side — reads product details, original photo is used (white bg OFF). Reorder, set cover, then Use all.")}</p>
                    <div className="grid gap-3">
                      {aiPhotos.map((p, idx) => (
                        <div key={p.id} className="bg-white rounded-2xl border p-2.5">
                          <div className="flex flex-wrap items-center gap-1.5 mb-2">
                            <b className="text-sm">#{idx + 1}</b>
                            <select value={p.side} aria-label={L("ছবির দিক", "Photo side")}
                              onChange={e => setAiPhotos(ps => ps.map(x => x.id === p.id ? { ...x, side: e.target.value } : x))}
                              className="min-h-[40px] border rounded-full px-3 py-1 text-xs font-bold bg-white">
                              {["Front","Back","Side","Other"].map(s => <option key={s}>{s}</option>)}
                            </select>
                            {aiCoverId === p.id
                              ? <span className="inline-flex min-h-[36px] items-center bg-purple-600 text-white text-xs font-black px-3 py-1 rounded-full">★ Cover</span>
                              : <button type="button" onClick={() => setAiCoverId(p.id)} className="min-h-[36px] bg-purple-50 text-purple-700 text-xs font-black px-3 py-1 rounded-full">{L("Cover koro","Set cover")}</button>}
                            <span className="ml-auto flex gap-1">
                              <button type="button" aria-label={L("বামে সরান", "Move left")} disabled={idx === 0} onClick={() => moveAiPhoto(p.id, -1)} className="grid h-9 w-9 place-items-center bg-slate-100 rounded-full text-xs font-black disabled:opacity-30">←</button>
                              <button type="button" aria-label={L("ডানে সরান", "Move right")} disabled={idx === aiPhotos.length - 1} onClick={() => moveAiPhoto(p.id, 1)} className="grid h-9 w-9 place-items-center bg-slate-100 rounded-full text-xs font-black disabled:opacity-30">→</button>
                              <button type="button" onClick={() => { removeAiPhoto(p.id); cameraRef.current?.click(); }} className="min-h-[36px] bg-emerald-50 text-emerald-700 rounded-full px-3 py-1 text-xs font-black">{L("Abar pic","Retake")}</button>
                              <button type="button" onClick={() => removeAiPhoto(p.id)} className="min-h-[36px] bg-red-50 text-red-600 rounded-full px-3 py-1 text-xs font-black">{L("Bad","Remove")}</button>
                            </span>
                          </div>
                          <div className={`grid gap-2 ${AI_WHITE_BG_AUTO ? "grid-cols-2" : "grid-cols-1"}`}>
                            <figure>{p.original ? <img src={p.original} alt="Original" className="w-full h-32 object-contain rounded-xl border bg-white" /> : <div className="w-full h-32 grid place-items-center rounded-xl border bg-white text-xs font-bold text-slate-400">AI Camera…</div>}<figcaption className="text-[11px] font-bold text-center mt-1">{L("Age — original","Before / Original")}</figcaption></figure>
                            {AI_WHITE_BG_AUTO && <figure>{p.processed ? <img src={p.processed} alt="AI processed photo" className="w-full h-32 object-contain rounded-xl border bg-white" /> : <div className="w-full h-32 grid place-items-center rounded-xl border bg-white text-xs font-bold text-slate-400 px-2 text-center">{p.busy ? L("White bg hocche…","Making white bg…") : L("Hoyni","Not available")}</div>}<figcaption className="text-[11px] font-bold text-center mt-1">{p.processed ? (p.processedKind === "fullscale" ? L("Pore — full-scale original","After — full-scale original") : L("Pore — sada bg, high scale","After — white bg, high scale")) : L("Pore — hoyni","After — not done")}</figcaption></figure>}
                          </div>
                          {p.note && <p className="text-xs text-purple-800 bg-purple-50 rounded-xl p-2 mt-2 font-bold">{p.note}</p>}
                          {p.error && <p className="text-xs text-amber-800 bg-amber-50 rounded-xl p-2 mt-2 font-bold">{p.error} — {L("original use kora jabe","original can be used")}</p>}
                          <div className={`grid gap-2 mt-2 ${AI_WHITE_BG_AUTO ? "grid-cols-2" : "grid-cols-1"}`}>
                            {AI_WHITE_BG_AUTO && <button type="button" disabled={p.busy || !p.processed} onClick={() => setAiPhotos(ps => ps.map(x => x.id === p.id ? { ...x, choice: "processed" } : x))}
                              className={`min-h-[44px] font-black rounded-xl px-2 py-2 text-sm disabled:opacity-40 ${p.choice === "processed" ? "grad text-white" : "bg-white border"}`}>{p.choice === "processed" ? "✓ " : ""}{p.processedKind === "fullscale" ? L("Full-scale","Full-scale") : L("Sada bg","White-bg")}</button>}
                            <button type="button" disabled={p.busy || !p.original} onClick={() => setAiPhotos(ps => ps.map(x => x.id === p.id ? { ...x, choice: "original" } : x))}
                              className={`min-h-[44px] font-black rounded-xl px-2 py-2 text-sm disabled:opacity-40 ${p.choice === "original" ? "grad text-white" : "bg-white border"}`}>{p.choice === "original" ? "✓ " : ""}{L("Original","Original")}</button>
                          </div>
                        </div>
                      ))}
                    </div>
                    {aiDetails && (
                      <div className="mt-3 bg-white rounded-xl border p-3">
                        <p className="font-black text-sm mb-2">{L("Sob pic theke detail (front+back merge)","Details from all photos (front+back merged)")} — {L("edit kora jabe","editable")}{aiPhotos.some(p => p.busy) && AI_WHITE_BG_AUTO ? L(" · white bg ekhono hocche, detail ready ✅"," · white bg still working, details ready ✅") : ""}</p>
                        <button type="button" onClick={() => applyAiDetails()}
                          className="grad text-white font-black rounded-xl px-4 py-2.5 text-sm w-full mb-2">
                          {AI_WHITE_BG_AUTO ? L("Detail ekhoni form-e boshao (white bg wait na kore)","Fill form with details now (don't wait for white bg)") : L("Detail form-e boshao","Fill form with details")}
                        </button>
                        <div className="grid gap-2">
                          {([["name",L("Nam (gm/ml shoho)","Name (with gm/ml)")],["brand","Brand"],
                             ["category","Category"],["subcategory","Subcategory"],["variant","Variant"],
                             ["packageSize","Package size"],["description","Description"]] as [string,string][]).map(([k,lab]) => (
                            <label key={k} className="block">
                              <span className="text-[11px] font-bold text-slate-500">{lab}
                                {aiDetails.uncertainFields?.includes(k) && <span className="ml-1 text-amber-600">⚠ {L("sure na, check koro","uncertain, check")}</span>}
                                {aiDetails.confidence?.[k] != null && <span className="ml-1 text-slate-400">{Math.round(aiDetails.confidence[k]*100)}%</span>}
                              </span>
                              <input value={aiDetails[k] || ""}
                                onChange={e => { aiDetailsEdited.current = true; setAiDetails((d: any) => ({ ...d, [k]: e.target.value })); }}
                                className={`border rounded-lg px-2.5 py-2 w-full text-sm ${aiDetails.uncertainFields?.includes(k) ? "border-amber-400 bg-amber-50" : ""}`} />
                            </label>))}
                          <label className="block"><span className="text-[11px] font-bold text-slate-500">Tags / SEO</span>
                            <input value={(aiDetails.tags || []).join(", ")}
                              onChange={e => { aiDetailsEdited.current = true; setAiDetails((d: any) => ({ ...d, tags: e.target.value.split(",").map((x: string) => x.trim()).filter(Boolean) })); }}
                              className="border rounded-lg px-2.5 py-2 w-full text-sm" /></label>
                          <div className="flex flex-wrap gap-3 text-sm font-bold">
                            <label className="flex items-center gap-1.5">
                              <input type="checkbox" className="w-4 h-4 accent-purple-600"
                                checked={aiDetails.isImported === true}
                                onChange={e => { aiDetailsEdited.current = true; setAiDetails((d: any) => ({ ...d, isImported: e.target.checked })); }} />
                              Imported {aiDetails.originEvidence ? `(${aiDetails.originEvidence})` : ""}
                            </label>
                            {aiDetails.suggestedPrice
                              ? <span className="text-purple-700">Suggested price (packet MRP): ৳{aiDetails.suggestedPrice} — {aiDetails.priceEvidence}</span>
                              : <span className="text-slate-400">{L("Price packet-e nai — nije likho","No price on packet — type it")}</span>}
                            <span className="text-slate-400">Stock: 10</span>
                          </div>
                        </div>
                      </div>
                    )}
                    <button type="button" disabled={aiPhotos.some(p => p.busy) || !!upload}
                      onClick={useAllAiPhotos}
                      className="grad text-white font-black rounded-xl px-4 py-3 text-sm w-full mt-3 disabled:opacity-40">
                      {aiPhotos.some(p => p.busy)
                        ? L("AI Camera cholche…","AI Camera working…")
                        : L(`Use all — ${aiPhotos.length}ta pic + detail add koro`, `Use all — add ${aiPhotos.length} photos + details`)}
                    </button>
                  </div>
                )}
                {uploadOk && <p role="status" className="text-sm text-emerald-700 bg-emerald-50 rounded-xl p-2.5 mt-2 font-bold">{uploadOk}</p>}
                {uploadError && <p role="alert" className="text-sm text-red-600 bg-red-50 rounded-xl p-2.5 mt-2">{uploadError}</p>}
              </div>
              <div className="flex gap-2 items-start">
                <input data-paste-url="1" aria-label={t("products.imageUrlPlaceholder")} placeholder={t("products.imageUrlPlaceholder")} value={imageUrl}
                  onPaste={onUrlPaste}
                  onChange={e => setImageUrl(e.target.value)}
                  onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); addImageUrl(); } }}
                  className={input} />
                <button type="button" onClick={addImageUrl}
                  className="shrink-0 whitespace-nowrap flex min-h-[44px] items-center gap-1 bg-purple-50 text-purple-700 font-black rounded-xl px-4 py-2.5">
                  <ImagePlus size={17} /> {t("products.add")}
                </button>
              </div>
            </div>
          </div>

          {msg && <p role="status" className="bg-purple-50 text-purple-800 rounded-xl p-3 mt-5 text-sm font-bold break-words">{msg}</p>}
          <div className="flex flex-wrap gap-2 mt-3">
            <button disabled={saving}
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

      <div className="flex gap-2 items-start mb-3 max-w-md">
        <input value={search} aria-label={t("products.searchPlaceholder")} onChange={e => setSearch(e.target.value)} placeholder={t("products.searchPlaceholder")}
          className={input} />
        <SmartCameraSearch lang={lang} onSaved={load} onEditFull={startEdit}
          onAddProduct={({ barcode, image }) => {
            cancelEdit();
            setForm(f => ({ ...f, barcode: barcode || f.barcode,
              images: image && !f.images.includes(image) ? [...f.images, image] : f.images }));
            setMsg(L("নতুন পণ্যের তথ্য দিন, তারপর Add চাপুন", "Enter the new product details, then press Add"));
            requestAnimationFrame(() => formRef.current?.scrollIntoView({ block: "start" }));
          }} />
      </div>
      {loading && <div className="bg-white rounded-3xl h-40 animate-pulse mb-3" />}
      <div className="md:hidden space-y-2.5 mb-3">
        {items.map(p => {
          const thumb = imageUrls(p.images?.length ? p.images : p.image)[0];
          return (
            <article key={p._id} className={`bg-white rounded-3xl shadow-sm p-3.5 ${editingId === p._id ? "ring-2 ring-purple-500" : ""}`}>
              <button type="button" aria-label={`${t("products.edit")}: ${p.name}`} className="flex w-full gap-3 items-start min-w-0 text-left" onClick={() => startEdit(p)}>
                {thumb ? <img decoding="async" loading="lazy" src={optimizedImage(thumb, 192)} alt="" className="w-14 h-14 object-cover rounded-xl border bg-purple-50 shrink-0" />
                  : <span className="w-14 h-14 grid place-items-center rounded-xl bg-purple-50 text-xl shrink-0"><Package size={20} strokeWidth={2.2} aria-hidden="true" className="inline-block shrink-0" /></span>}
                <span className="block min-w-0 flex-1">
                  <b className="block break-words leading-snug">{p.name}</b>
                  <span className="block text-xs text-slate-400 break-words">{[p.sku, p.brand?.name, p.packageSize, p.category?.name].filter(Boolean).join(" • ")}</span>
                  <span className="block mt-1 font-black">{taka(p.discountPrice || p.price)}
                    {p.discountPrice ? <span className="text-slate-400 line-through ml-1 font-bold">{taka(p.price)}</span> : ""}
                    <span className={`ml-2 text-sm ${p.availableStock === 0 ? "text-red-600" : p.availableStock <= (p.lowStockThreshold ?? 5) ? "text-amber-600" : "text-slate-500"}`}>
                      {t("products.colStock")}: {p.availableStock}</span>
                  </span>
                  <span className="block text-xs text-slate-400">{t("products.colReserved")}: {p.reservedStock} • {t("products.colSold")}: {p.soldCount} • {p.isActive ? <><span className="mr-1 inline-block h-2 w-2 rounded-full bg-green-500 align-middle" />{t("products.active")}</> : <><span className="mr-1 inline-block h-2 w-2 rounded-full bg-slate-300 align-middle" />{t("products.inactive")}</>}</span>
                </span>
              </button>
              <div className="flex flex-wrap gap-1.5 mt-3">
                <button type="button" onClick={() => startEdit(p)} className="inline-flex items-center gap-1 grad text-white font-bold px-4 py-2 min-h-[44px] rounded-full text-sm"><Pencil size={13} /> {t("products.edit")}</button>
                <button onClick={() => stock(p._id, "StockIn")} className="inline-flex min-h-[44px] items-center bg-green-50 text-green-700 font-bold px-3.5 py-2 rounded-full text-sm"><PackagePlus size={15} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" />{t("products.stockIn")}</button>
                <button onClick={() => stock(p._id, "StockOut")} className="inline-flex min-h-[44px] items-center bg-red-50 text-red-600 font-bold px-3.5 py-2 rounded-full text-sm"><PackageMinus size={15} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" />{t("products.stockOut")}</button>
                <button onClick={() => api(`/api/admin/products/${p._id}`, { method: "PATCH", body: JSON.stringify({ isActive: !p.isActive }) }).then(load).catch(e => setMsg(e.message))}
                  className="inline-flex min-h-[44px] items-center bg-purple-50 text-purple-700 font-bold px-3.5 py-2 rounded-full text-sm"><Power size={15} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" />{p.isActive ? t("products.deactivate") : t("products.activate")}</button>
              </div>
            </article>
          );
        })}
        {!loading && items.length === 0 && <p className="bg-white rounded-3xl p-6 text-center text-slate-400">{t("products.empty")}</p>}
      </div>
      <Reveal>
        <div className="hidden md:block bg-white rounded-3xl shadow-sm overflow-x-auto max-w-full" tabIndex={0} role="region" aria-label={t("products.title")}>
          <table className="w-full text-sm min-w-[820px]">
            <thead>
              <tr className="text-left text-slate-500 border-b">
                <th scope="col" className="px-3 py-3">{t("products.colImage")}</th><th scope="col" className="px-3 py-3">{t("products.colProduct")}</th><th scope="col" className="px-3 py-3">{t("products.colCategory")}</th><th scope="col" className="px-3 py-3">{t("products.colPrice")}</th>
                <th scope="col" className="px-3 py-3">{t("products.colStock")}</th><th scope="col" className="px-3 py-3">{t("products.colReserved")}</th><th scope="col" className="px-3 py-3">{t("products.colSold")}</th><th scope="col" className="px-3 py-3">{t("products.colStatus")}</th><th scope="col" className="px-3 py-3">{t("products.colActions")}</th>
              </tr>
            </thead>
            <tbody>
              {items.map(p => {
                const thumb = imageUrls(p.images?.length ? p.images : p.image)[0];
                return (
                  <tr key={p._id} className={`border-b last:border-0 hover:bg-purple-50/50 ${editingId === p._id ? "bg-purple-50" : ""}`}>
                    <td className="px-3 py-3">
                      {thumb ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img decoding="async" loading="lazy" src={optimizedImage(thumb, 192)} alt="" className="w-12 h-12 object-cover rounded-xl border bg-purple-50" />
                      ) : (
                        <span className="w-12 h-12 grid place-items-center rounded-xl bg-purple-50 text-xl"><Package size={20} strokeWidth={2.2} aria-hidden="true" className="inline-block shrink-0" /></span>
                      )}
                    </td>
                    <td className="px-3 py-3 font-medium max-w-[220px] break-words"><button type="button" aria-label={`${t("products.edit")}: ${p.name}`} className="text-left font-medium break-words hover:text-purple-700 hover:underline" onClick={() => startEdit(p)}>
                      {p.name}
                      <span className="block text-xs text-slate-400">
                        {p.sku}{p.brand?.name ? ` • ${p.brand.name}` : ""}{p.packageSize ? ` • ${p.packageSize}` : ""}
                      </span>
                      <span className="text-xs">
                        {p.isFlashSale && <Zap size={14} strokeWidth={2.2} aria-hidden="true" className="mr-1 inline-block shrink-0 align-[-2px] text-amber-500" />}{p.isBestSeller && <Trophy size={14} strokeWidth={2.2} aria-hidden="true" className="mr-1 inline-block shrink-0 align-[-2px] text-amber-500" />}{p.isImported && <Globe size={14} strokeWidth={2.2} aria-hidden="true" className="inline-block shrink-0 align-[-2px] text-sky-600" />}
                      </span>
                      </button>
                    </td>
                    <td className="px-3 py-3">{p.category?.name}</td>
                    <td className="px-3 py-3 whitespace-nowrap tabular-nums">{taka(p.discountPrice || p.price)}{p.discountPrice ? <span className="text-slate-400 line-through ml-1">{taka(p.price)}</span> : ""}</td>
                    <td className="px-3 py-3 tabular-nums"><b className={p.availableStock === 0 ? "text-red-600" : p.availableStock <= (p.lowStockThreshold ?? 5) ? "text-amber-600" : ""}>{p.availableStock}</b></td>
                    <td className="px-3 py-3 tabular-nums">{p.reservedStock}</td><td className="px-3 py-3 tabular-nums">{p.soldCount}</td>
                    <td className="px-3 py-3 whitespace-nowrap">{p.isActive ? <><span className="mr-1 inline-block h-2 w-2 rounded-full bg-green-500 align-middle" />{t("products.active")}</> : <><span className="mr-1 inline-block h-2 w-2 rounded-full bg-slate-300 align-middle" />{t("products.inactive")}</>}</td>
                    <td className="px-3 py-3 whitespace-nowrap">
                      <button onClick={() => startEdit(p)}
                        className="inline-flex min-h-[40px] items-center gap-1 grad text-white font-bold px-4 py-1.5 rounded-full mr-1">
                        <Pencil size={13} /> {t("products.edit")}
                      </button>
                      <button onClick={() => stock(p._id, "StockIn")} className="inline-flex min-h-[40px] items-center rounded-full bg-green-50 px-3 text-green-700 font-bold mr-1"><PackagePlus size={15} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" />{t("products.stockIn")}</button>
                      <button onClick={() => stock(p._id, "StockOut")} className="inline-flex min-h-[40px] items-center rounded-full bg-red-50 px-3 text-red-600 font-bold mr-1"><PackageMinus size={15} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" />{t("products.stockOut")}</button>
                      <button onClick={() => api(`/api/admin/products/${p._id}`, { method: "PATCH", body: JSON.stringify({ isActive: !p.isActive }) }).then(load).catch(e => setMsg(e.message))}
                        className="inline-flex min-h-[40px] items-center rounded-full bg-purple-50 px-3 text-purple-700 font-bold"><Power size={15} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" />{p.isActive ? t("products.deactivate") : t("products.activate")}</button>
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
