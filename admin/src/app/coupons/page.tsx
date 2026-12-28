"use client";
import { Check, Eye, EyeOff, Globe, LoaderCircle, Pencil, Plus, Save, Search, ShoppingBag, Star, TicketPercent, Trash2, UserRound, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { api, fmtDate } from "@/lib/api";
import { useLang } from "@/lib/i18n";
import CouponAbuse from "@/components/CouponAbuse";

const EMPTY: any = { code: "", discountType: "percent", discountValue: 10, minOrder: 0, maxDiscount: "", expiresAt: "", usageLimit: "", isActive: true, isVisible: false, isSpecial: false, products: [] };
// Expiry DISPLAY is DD-MM-YY via fmtDate (King rule). This helper only
// builds the <input type="date"> value, which must be YYYY-MM-DD, in
// Asia/Dhaka — deterministic parts, no locale-dependent date string.
const dhakaDateInputValue = (v: any): string => {
  const d = new Date(v);
  if (isNaN(d.getTime())) return "";
  const p = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Dhaka", day: "2-digit", month: "2-digit", year: "numeric" }).formatToParts(d);
  const g = (t: string) => p.find(x => x.type === t)?.value || "";
  return `${g("year")}-${g("month")}-${g("day")}`;
};

export default function AdminCoupons() {
  const { lang } = useLang();
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
  const [list, setList] = useState<any[]>([]);
  const [products, setProducts] = useState<any[]>([]);
  const [search, setSearch] = useState("");
  const [form, setForm] = useState<any>(EMPTY);
  const [editing, setEditing] = useState<string>("");
  const [msg, setMsg] = useState("");
  const load = () => api("/api/admin/coupons").then(d => setList(d.data)).catch(e => setMsg(e.message));
  useEffect(() => {
    load();
    api("/api/admin/products").then(d => setProducts((d.data || []).filter((p: any) => p.isActive !== false))).catch(() => {});
  }, []);
  const selected: string[] = (form.products || []).map(String);
  const toggleProduct = (id: string) => {
    const adding = !selected.includes(id);
    // Product coupon publishes on save (King FAPORBAZ fix) — reflect that.
    setForm({ ...form, products: adding ? [...selected, id] : selected.filter(x => x !== id),
      isVisible: adding ? true : form.isVisible });
  };
  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (q ? products.filter(p => p.name.toLowerCase().includes(q)) : products).slice(0, 60);
  }, [products, search]);
  const productName = (id: any) => products.find(p => String(p._id) === String(id?._id || id))?.name || id?.name || "";
  // King: same product maximum 1 coupon (other coupon's product is locked here).
  const assignedElsewhere = new Map<string, string>();
  for (const c of list) if (String(c._id) !== String(editing))
    for (const pr of c.products || []) assignedElsewhere.set(String(pr?._id || pr), c.code);

  const save = async (e: any) => { e.preventDefault(); try {
    if (!String(form.code).trim() || !(Number(form.discountValue) > 0)) { setMsg(L("কোড ও ০-এর বেশি ছাড় দিন", "Enter a code and a discount above 0")); return; }
    if (form.discountType === "percent" && Number(form.discountValue) > 100) { setMsg(L("শতাংশ ছাড় ১০০-এর বেশি হতে পারে না", "Percent discount cannot exceed 100")); return; }
    if (form.usageLimit && (!Number.isInteger(Number(form.usageLimit)) || Number(form.usageLimit) < 1)) { setMsg(L("ব্যবহারের সীমা কমপক্ষে ১ হতে হবে", "Usage limit must be at least 1")); return; }
    const payload = { ...form, code: String(form.code).trim().toUpperCase(), discountValue: Number(form.discountValue),
      minOrder: Number(form.minOrder || 0), products: selected,
      maxDiscount: form.maxDiscount ? Number(form.maxDiscount) : (editing ? null : undefined),
      expiresAt: form.expiresAt ? new Date(`${form.expiresAt}T23:59:59+06:00`).toISOString() : (editing ? null : undefined),
      usageLimit: form.usageLimit ? Number(form.usageLimit) : (editing ? null : undefined),
      // Product coupon publishes on save; a general coupon is shown only
      // if admin ticked Visible (otherwise hidden special, code-only).
      isVisible: selected.length ? true : !!form.isVisible };
    if (editing) await api(`/api/admin/coupons/${editing}`, { method: "PATCH", body: JSON.stringify(payload) });
    else await api("/api/admin/coupons", { method: "POST", body: JSON.stringify(payload) });
    setMsg(editing ? L("কুপন আপডেট হয়েছে", "Coupon updated") : selected.length ? L("প্রোডাক্ট কুপন যোগ হয়েছে — কাস্টমার এখন দেখতে পাবে", "Product coupon added — customers can now see it") : form.isVisible ? L("কুপন যোগ হয়েছে — চেকআউটে সব কাস্টমার দেখবে", "Coupon added — all customers will see it at checkout") : L("কুপন যোগ হয়েছে (লুকানো বিশেষ)", "Coupon added (hidden special)"));
    setForm(EMPTY); setEditing(""); load();
  } catch (err: any) { setMsg(err.message); } };
  const edit = (c: any) => {
    setEditing(c._id);
    setForm({ code: c.code, discountType: c.discountType, discountValue: c.discountValue, minOrder: c.minOrder || 0,
      maxDiscount: c.maxDiscount || "", expiresAt: c.expiresAt ? dhakaDateInputValue(c.expiresAt) : "", usageLimit: c.usageLimit || "",
      isActive: c.isActive !== false, isVisible: !!c.isVisible, isSpecial: !!c.isSpecial,
      products: (c.products || []).map((p: any) => String(p._id || p)) });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const [visBusy, setVisBusy] = useState<string>("");
  // King: Hidden button looked useless (disabled with no product). It now
  // works for every coupon: Show = customers see it at checkout (product
  // coupon also on that product), Hide = code-only special again.
  const toggleVisible = async (c: any) => {
    const next = !c.isVisible;
    setVisBusy(c._id);
    setList(prev => prev.map(x => x._id === c._id ? { ...x, isVisible: next } : x));
    try {
      await api(`/api/admin/coupons/${c._id}`, { method: "PATCH", body: JSON.stringify({ isVisible: next }) });
      setMsg(next
        ? L(`"${c.code}" এখন কাস্টমার দেখবে (চেকআউটে)`, `"${c.code}" is now SHOWING — customers will see it at checkout`)
        : L(`"${c.code}" এখন লুকানো — শুধু কোড লিখলেই ছাড়`, `"${c.code}" is now HIDDEN — discount only by typing the code`));
      load();
    } catch (e: any) {
      setList(prev => prev.map(x => x._id === c._id ? { ...x, isVisible: c.isVisible } : x));
      setMsg(e.message);
    } finally { setVisBusy(""); }
  };
  const toggle = (c: any) => api(`/api/admin/coupons/${c._id}`, { method: "PATCH", body: JSON.stringify({ isActive: !c.isActive }) }).then(load).catch(e => setMsg(e.message));
  const remove = async (c: any) => {
    if (!window.confirm(L(`"${c.code}" কুপন একদম মুছে ফেলবেন?\nএটা আর ফেরত আসবে না।`, `Permanently delete coupon "${c.code}"?\nThis cannot be undone.`))) return;
    try {
      await api(`/api/admin/coupons/${c._id}`, { method: "DELETE" });
      setList(prev => prev.filter(x => x._id !== c._id));
      if (editing === c._id) { setEditing(""); setForm(EMPTY); }
      setMsg(L(`"${c.code}" কুপন একদম মুছে ফেলা হয়েছে`, `Coupon "${c.code}" permanently deleted`));
      load();
    } catch (e: any) { setMsg(e.message); }
  };

  return (<div>
    <h1 className="text-2xl sm:text-3xl font-black mb-1"><TicketPercent size={24} strokeWidth={2.2} aria-hidden="true" className="mr-2 inline-block shrink-0 align-[-4px]" /> {L("কুপনসমূহ", "Coupons")}</h1>
    <p className="text-sm text-slate-500 mb-4">{L("কোন প্রোডাক্টের জন্য কোন কুপন হবে নিজে ঠিক করুন। প্রোডাক্ট বেছে দিলে কাস্টমার সেই প্রোডাক্টে কুপন দেখবে, চাপলেই ছাড় পাবে। প্রোডাক্ট না বাছলে কুপন লুকানো থাকবে (বিশেষ কাস্টমার কোড লিখে ব্যবহার করবে)। নিচের দেখান/লুকান বাটনে যেকোনো কুপন দেখানো বা লুকানো যাবে।", "Choose which coupon applies to which product. If you select a product, customers will see the coupon on that product and tap to get the discount. With no product selected, the coupon stays hidden (special customers type the code). Use the Show/Hide button below to show or hide any coupon.")}</p>
    {msg && <p role="status" className="bg-purple-50 text-purple-800 rounded-xl p-3 mb-3 text-sm font-bold">{msg}</p>}
    {/* King: coupon abuse — collapsed by default, loads on open */}
    <CouponAbuse collapsible />
    <form onSubmit={save} className="bg-white rounded-3xl shadow-sm p-4 mb-4 space-y-3">
      <div className="flex flex-wrap gap-2 items-center">
        <input required aria-label={L("কুপন কোড", "Coupon code")} value={form.code} onChange={e => setForm({ ...form, code: e.target.value })} placeholder={L("কোড যেমন FIROZA15", "Code e.g. FIROZA15")} className="min-h-[44px] border rounded-full px-4 py-2 font-bold uppercase" />
        <select aria-label={L("ছাড়ের ধরন", "Discount type")} value={form.discountType} onChange={e => setForm({ ...form, discountType: e.target.value })} className="min-h-[44px] border rounded-full px-4 py-2 bg-white">
          <option value="percent">{L("শতাংশ %", "Percent %")}</option><option value="fixed">{L("টাকা ৳", "Fixed ৳")}</option></select>
        <input required aria-label={L("ছাড়ের পরিমাণ", "Discount value")} type="number" min="1" value={form.discountValue} onChange={e => setForm({ ...form, discountValue: e.target.value })} className="min-h-[44px] border rounded-full px-4 py-2 w-28" />
        <input type="number" min="0" value={form.minOrder} onChange={e => setForm({ ...form, minOrder: e.target.value })} aria-label={L("সর্বনিম্ন অর্ডার", "Minimum order")} placeholder={L("সর্বনিম্ন অর্ডার", "Minimum order")} className="min-h-[44px] border rounded-full px-4 py-2 w-36" />
        <input type="number" min="0" value={form.maxDiscount} onChange={e => setForm({ ...form, maxDiscount: e.target.value })} placeholder={L("সর্বোচ্চ ছাড় ৳ (ঐচ্ছিক)", "Max discount ৳ (optional)")} aria-label={L("সর্বোচ্চ ছাড়", "Max discount")} className="min-h-[44px] border rounded-full px-4 py-2 w-44" />
        <label className="flex items-center gap-1 text-sm font-bold">{L("মেয়াদ", "Expires")}
          <input type="date" value={form.expiresAt} onChange={e => setForm({ ...form, expiresAt: e.target.value })} className="min-h-[44px] border rounded-full px-4 py-2 bg-white" /></label>
        <input type="number" min="1" step="1" value={form.usageLimit} onChange={e => setForm({ ...form, usageLimit: e.target.value })} placeholder={L("ব্যবহারের সীমা (ঐচ্ছিক)", "Usage limit (optional)")} aria-label={L("ব্যবহারের সীমা", "Usage limit")} className="min-h-[44px] border rounded-full px-4 py-2 w-44" />
        <label className="flex items-center gap-1 text-sm font-bold" title={selected.length ? L("প্রোডাক্ট কুপন সেভ করলেই কাস্টমার দেখবে; পরে লুকান বাটনে লুকানো যাবে", "A product coupon shows as soon as you save; use the Hide button later to hide it") : L("টিক দিলে চেকআউটে সব কাস্টমার দেখবে; না দিলে লুকানো বিশেষ", "Tick to show to all customers at checkout; unticked = hidden special")}>
          <input type="checkbox" disabled={selected.length > 0} checked={selected.length > 0 || !!form.isVisible}
            onChange={e => setForm({ ...form, isVisible: e.target.checked })} /> <Eye size={16} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" />{L("কাস্টমার দেখবে", "Visible to customers (Show)")}</label>
        <label className="flex items-center gap-1 text-sm font-bold text-amber-700">
          <input type="checkbox" checked={!!form.isSpecial} onChange={e => setForm({ ...form, isSpecial: e.target.checked })} />
          <Star size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("বিশেষ — সারাজীবন বারবার", "Special — lifetime, unlimited use")}</label>
        <button className="inline-flex min-h-[44px] items-center grad text-white font-black px-5 py-2 rounded-full">{editing ? <><Save size={16} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" />{L("আপডেট করুন", "Update")}</> : <><Plus size={16} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" />{L("যোগ করুন", "Add coupon")}</>}</button>
        {editing && <button type="button" onClick={() => { setEditing(""); setForm(EMPTY); }} className="inline-flex min-h-[44px] items-center bg-slate-100 font-black px-4 py-2 rounded-full">{L("বাতিল", "Cancel")}</button>}
      </div>
      <div>
        <p className="font-black text-sm mb-1"><ShoppingBag size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("কোন প্রোডাক্টের জন্য এই কুপন?", "Which products is this coupon for?")} <span className="text-purple-700">({L(`${selected.length}টি বাছা হয়েছে`, `${selected.length} selected`)})</span></p>
        {selected.length > 0 && <p className="text-xs text-green-700 font-bold mb-2"><Check size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {selected.map(productName).filter(Boolean).join(", ")}</p>}
        <label className="relative block w-full max-w-sm mb-2"><Search size={17} strokeWidth={2.2} aria-hidden="true" className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" />
          <input value={search} aria-label={L("প্রোডাক্ট খুঁজুন", "Search products")} onChange={e => setSearch(e.target.value)} placeholder={L("প্রোডাক্ট খুঁজুন…", "Search products…")}
          className="min-h-[44px] border rounded-full pl-11 pr-4 py-2 w-full outline-none focus:border-purple-500" /></label>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-1.5 max-h-64 overflow-y-auto pr-1">
          {shown.map(p => {
            const on = selected.includes(String(p._id));
            const discounted = p.discountPrice && p.discountPrice < p.price;
            const otherCoupon = assignedElsewhere?.get(String(p._id));
            // King: already discounted -> no coupon; one product -> max 1 coupon.
            const locked = !on && (!!discounted || !!otherCoupon);
            return (
              <label key={p._id} className={`flex items-start gap-2 border-2 rounded-2xl px-3 py-2 text-sm ${locked ? "border-slate-100 bg-slate-50 opacity-60 cursor-not-allowed" : "cursor-pointer"} ${on ? "border-purple-600 bg-purple-50" : "border-slate-200"}`}>
                <input type="checkbox" checked={on} disabled={locked} onChange={() => toggleProduct(String(p._id))} className="mt-1 accent-purple-700" />
                <span className="min-w-0"><b className="block break-words">{p.name}</b>
                  <span className="text-slate-500">৳{discounted ? p.discountPrice : p.price}{discounted ? L(" • ইতিমধ্যে ছাড় আছে — কুপন আসবে না", "• already discounted — no coupon") : otherCoupon && !on ? L(` • ইতিমধ্যে "${otherCoupon}" কুপন আছে — এক পণ্যে সর্বোচ্চ ১ কুপন`, ` • already has coupon "${otherCoupon}" — max 1 coupon per product`) : ""}</span></span>
              </label>);
          })}
          {shown.length === 0 && <p className="text-slate-400 text-sm py-4">{L("প্রোডাক্ট পাওয়া যায়নি", "No products found")}</p>}
        </div>
      </div>
    </form>
    <div className="space-y-2">{list.map(c => {
      const names = (c.products || []).map(productName).filter(Boolean);
      return (
      <div key={c._id} className="bg-white rounded-3xl shadow-sm p-4 flex flex-wrap gap-2 items-center">
        <b className="text-purple-700 text-lg">{c.code}</b>
        <span className="font-black">{c.discountType === "percent" ? L(`${c.discountValue}% ছাড়`, `${c.discountValue}% off`) : L(`৳${c.discountValue} ছাড়`, `৳${c.discountValue} off`)}</span>
        <span className="text-sm text-slate-500">{L(`সর্বনিম্ন ৳${c.minOrder || 0} • ব্যবহৃত ${c.usedCount || 0} বার`, `Min ৳${c.minOrder || 0} • used ${c.usedCount || 0} times`)}
          {c.maxDiscount ? ` • ${L("সর্বোচ্চ ছাড়", "Max")} ৳${c.maxDiscount}` : ""}
          {c.expiresAt ? ` • ${L("মেয়াদ", "Expires")} ${fmtDate(c.expiresAt)}` : ""}
          {c.usageLimit ? ` • ${L("সীমা", "Limit")} ${c.usedCount || 0}/${c.usageLimit}` : ""}</span>
        <span className={`text-xs font-black px-2.5 py-1 rounded-full ${c.isSpecial ? "bg-amber-100 text-amber-700" : "bg-slate-100 text-slate-600"}`}>{c.isSpecial ? <><Star size={13} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" />{L("বিশেষ — সারাজীবন বারবার", "Special — lifetime, unlimited")}</> : <><UserRound size={13} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" />{L("এক কাস্টমার জীবনে একবার", "One customer, once in life")}</>}</span>
        <span className={`text-xs font-black px-2.5 py-1 rounded-full ${names.length ? "bg-green-100 text-green-700" : "bg-slate-100 text-slate-600"}`}>
          {names.length ? <><ShoppingBag size={13} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" />{names.join(", ")}</> : c.isVisible ? <><Globe size={13} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" />{L("প্রোডাক্ট নেই — চেকআউটে সবাই দেখবে", "No product — shown to everyone at checkout")}</> : <><EyeOff size={13} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" />{L("প্রোডাক্ট নেই — লুকানো বিশেষ", "No product — hidden special")}</>}</span>
        <button onClick={() => edit(c)} className="ml-auto bg-purple-100 text-purple-700 inline-flex min-h-[44px] items-center font-black text-sm px-4 py-1.5 rounded-full"><Pencil size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("প্রোডাক্ট বদলান", "Change products")}</button>
        <button type="button" onClick={() => toggleVisible(c)} disabled={visBusy === c._id} aria-pressed={!!c.isVisible}
          title={c.isVisible ? L("এখন দেখাচ্ছে — চাপলে লুকিয়ে যাবে", "Currently showing — tap to hide") : L("এখন লুকানো — চাপলে কাস্টমার দেখবে", "Currently hidden — tap to show to customers")}
          className={`inline-flex min-h-[44px] items-center font-black text-sm px-4 py-1.5 rounded-full border-2 disabled:opacity-50 ${c.isVisible ? "bg-blue-600 border-blue-600 text-white" : "bg-white border-slate-300 text-slate-700"}`}>{visBusy === c._id ? <><LoaderCircle size={16} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px] animate-spin" />…</> : c.isVisible ? <><Eye size={16} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" />{L("দেখাচ্ছে — লুকাতে চাপুন", "Showing — Tap to Hide")}</> : <><EyeOff size={16} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" />{L("লুকানো — দেখাতে চাপুন", "Hidden — Tap to Show")}</>}</button>
        <button onClick={() => toggle(c)} aria-pressed={!!c.isActive} className={`inline-flex min-h-[44px] items-center font-black text-sm px-4 py-1.5 rounded-full ${c.isActive ? "bg-green-100 text-green-700" : "bg-red-50 text-red-600"}`}>{c.isActive ? <><Check size={16} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" />{L("চালু", "Active")}</> : <><X size={16} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" />{L("বন্ধ", "Off")}</>}</button>
        <button onClick={() => remove(c)} title={L("একদম মুছুন", "Delete permanently")} aria-label={L(`কুপন ${c.code} একদম মুছুন`, `Delete coupon ${c.code} permanently`)}
          className="bg-red-600 hover:bg-red-700 text-white inline-flex min-h-[44px] items-center font-black text-sm px-4 py-1.5 rounded-full"><Trash2 size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("মুছুন", "Delete")}</button>
      </div>); })}
      {list.length === 0 && <p className="bg-white rounded-3xl p-8 text-center text-slate-400">{L("কোনো কুপন নেই", "No coupons yet")}</p>}
    </div></div>);
}
