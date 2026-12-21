"use client";
import { useEffect, useMemo, useState } from "react";
import { api } from "@/lib/api";
import { useLang } from "@/lib/i18n";

const EMPTY: any = { code: "", discountType: "percent", discountValue: 10, minOrder: 0, isActive: true, isVisible: true, isSpecial: false, products: [] };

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
  const toggleProduct = (id: string) =>
    setForm({ ...form, products: selected.includes(id) ? selected.filter(x => x !== id) : [...selected, id] });
  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (q ? products.filter(p => p.name.toLowerCase().includes(q)) : products).slice(0, 60);
  }, [products, search]);
  const productName = (id: any) => products.find(p => String(p._id) === String(id?._id || id))?.name || id?.name || "";

  const save = async (e: any) => { e.preventDefault(); try {
    const payload = { ...form, code: String(form.code).toUpperCase(), discountValue: Number(form.discountValue),
      minOrder: Number(form.minOrder || 0), products: selected,
      // No product chosen = special/hidden coupon, never shown to customers.
      isVisible: selected.length ? !!form.isVisible : false };
    if (editing) await api(`/api/admin/coupons/${editing}`, { method: "PATCH", body: JSON.stringify(payload) });
    else await api("/api/admin/coupons", { method: "POST", body: JSON.stringify(payload) });
    setMsg(editing ? L("✅ কুপন আপডেট হয়েছে", "✅ Coupon updated") : selected.length ? L("✅ প্রোডাক্ট কুপন যোগ হয়েছে — কাস্টমার এখন দেখতে পাবে", "✅ Product coupon added — customers can now see it") : L("✅ কুপন যোগ হয়েছে (লুকানো special)", "✅ Coupon added (hidden special)"));
    setForm(EMPTY); setEditing(""); load();
  } catch (err: any) { setMsg(err.message); } };
  const edit = (c: any) => {
    setEditing(c._id);
    setForm({ code: c.code, discountType: c.discountType, discountValue: c.discountValue, minOrder: c.minOrder || 0,
      isActive: c.isActive !== false, isVisible: !!c.isVisible, isSpecial: !!c.isSpecial,
      products: (c.products || []).map((p: any) => String(p._id || p)) });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const toggleVisible = (c: any) => api(`/api/admin/coupons/${c._id}`, { method: "PATCH", body: JSON.stringify({ isVisible: !c.isVisible }) }).then(load).catch(e => setMsg(e.message));
  const toggle = (c: any) => api(`/api/admin/coupons/${c._id}`, { method: "PATCH", body: JSON.stringify({ isActive: !c.isActive }) }).then(load).catch(e => setMsg(e.message));
  const remove = async (c: any) => {
    if (!window.confirm(`🗑️ "${c.code}" কুপন একদম মুছে ফেলবেন?\nএটা আর ফেরত আসবে না।\n\nPermanently delete coupon "${c.code}"? This cannot be undone.`)) return;
    try {
      await api(`/api/admin/coupons/${c._id}`, { method: "DELETE" });
      setList(prev => prev.filter(x => x._id !== c._id));
      if (editing === c._id) { setEditing(""); setForm(EMPTY); }
      setMsg(L(`🗑️ "${c.code}" কুপন একদম মুছে ফেলা হয়েছে`, `🗑️ Coupon "${c.code}" permanently deleted`));
      load();
    } catch (e: any) { setMsg(e.message); }
  };

  return (<div>
    <h1 className="text-2xl sm:text-3xl font-black mb-1">🎟️ {L("কুপনসমূহ", "Coupons")}</h1>
    <p className="text-sm text-slate-500 mb-4">{L("কোন প্রোডাক্টের জন্য কোন কুপন হবে নিজে ঠিক করুন। প্রোডাক্ট বেছে দিলে কাস্টমার সেই প্রোডাক্টে কুপন দেখবে, চাপলেই ছাড় পাবে। প্রোডাক্ট না বাছলে কুপন লুকানো থাকবে (special কাস্টমার কোড লিখে ব্যবহার করবে)।", "Choose which coupon applies to which product. If you select a product, customers will see the coupon on that product and tap to get the discount. With no product selected, the coupon stays hidden (special customers type the code).")}</p>
    {msg && <p className="bg-purple-50 text-purple-800 rounded-xl p-3 mb-3 text-sm font-bold">{msg}</p>}
    <form onSubmit={save} className="bg-white rounded-3xl shadow-sm p-4 mb-4 space-y-3">
      <div className="flex flex-wrap gap-2 items-center">
        <input required value={form.code} onChange={e => setForm({ ...form, code: e.target.value })} placeholder={L("কোড যেমন FIROZA15", "Code e.g. FIROZA15")} className="border rounded-full px-3 py-2 font-bold uppercase" />
        <select value={form.discountType} onChange={e => setForm({ ...form, discountType: e.target.value })} className="border rounded-full px-3 py-2 bg-white">
          <option value="percent">{L("শতাংশ %", "Percent %")}</option><option value="fixed">{L("টাকা ৳", "Fixed ৳")}</option></select>
        <input required type="number" min="1" value={form.discountValue} onChange={e => setForm({ ...form, discountValue: e.target.value })} className="border rounded-full px-3 py-2 w-24" />
        <input type="number" min="0" value={form.minOrder} onChange={e => setForm({ ...form, minOrder: e.target.value })} placeholder={L("সর্বনিম্ন অর্ডার", "Minimum order")} className="border rounded-full px-3 py-2 w-32" />
        <label className={`flex items-center gap-1 text-sm font-bold ${selected.length ? "" : "opacity-40"}`}>
          <input type="checkbox" disabled={!selected.length} checked={!!form.isVisible && selected.length > 0}
            onChange={e => setForm({ ...form, isVisible: e.target.checked })} /> {L("কাস্টমার দেখবে", "Visible to customers")}</label>
        <label className="flex items-center gap-1 text-sm font-bold text-amber-700">
          <input type="checkbox" checked={!!form.isSpecial} onChange={e => setForm({ ...form, isSpecial: e.target.checked })} />
          ⭐ {L("Special — সারাজীবন বারবার", "Special — lifetime, unlimited use")}</label>
        <button className="grad text-white font-black px-5 py-2 rounded-full">{editing ? L("💾 আপডেট করুন", "💾 Update") : L("যোগ করুন", "Add coupon")}</button>
        {editing && <button type="button" onClick={() => { setEditing(""); setForm(EMPTY); }} className="bg-slate-100 font-black px-4 py-2 rounded-full">{L("বাতিল", "Cancel")}</button>}
      </div>
      <div>
        <p className="font-black text-sm mb-1">🛍️ {L("কোন প্রোডাক্টের জন্য এই কুপন?", "Which products is this coupon for?")} <span className="text-purple-700">({L(`${selected.length}টি বাছা হয়েছে`, `${selected.length} selected`)})</span></p>
        {selected.length > 0 && <p className="text-xs text-green-700 font-bold mb-2">✅ {selected.map(productName).filter(Boolean).join(", ")}</p>}
        <input value={search} onChange={e => setSearch(e.target.value)} placeholder={L("🔍 প্রোডাক্ট খুঁজুন…", "🔍 Search products…")}
          className="border rounded-full px-4 py-2 w-full max-w-sm outline-none focus:border-purple-500 mb-2" />
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-1.5 max-h-64 overflow-y-auto pr-1">
          {shown.map(p => {
            const on = selected.includes(String(p._id));
            const discounted = p.discountPrice && p.discountPrice < p.price;
            return (
              <label key={p._id} className={`flex items-start gap-2 border-2 rounded-2xl px-3 py-2 cursor-pointer text-sm ${on ? "border-purple-600 bg-purple-50" : "border-slate-200"}`}>
                <input type="checkbox" checked={on} onChange={() => toggleProduct(String(p._id))} className="mt-1 accent-purple-700" />
                <span className="min-w-0"><b className="block break-words">{p.name}</b>
                  <span className="text-slate-500">৳{discounted ? p.discountPrice : p.price}{discounted ? L(" • ইতিমধ্যে ছাড় আছে (কুপনে আর ছাড় হবে না)", " • already discounted (coupon will not add more)") : ""}</span></span>
              </label>);
          })}
          {shown.length === 0 && <p className="text-slate-400 text-sm py-4">{L("প্রোডাক্ট পাওয়া যায়নি", "No products found")}</p>}
        </div>
      </div>
    </form>
    <div className="space-y-2">{list.map(c => {
      const names = (c.products || []).map(productName).filter(Boolean);
      return (
      <div key={c._id} className="bg-white rounded-2xl shadow-sm p-4 flex flex-wrap gap-2 items-center">
        <b className="text-purple-700 text-lg">{c.code}</b>
        <span className="font-black">{c.discountType === "percent" ? L(`${c.discountValue}% ছাড়`, `${c.discountValue}% off`) : L(`৳${c.discountValue} ছাড়`, `৳${c.discountValue} off`)}</span>
        <span className="text-sm text-slate-500">{L(`সর্বনিম্ন ৳${c.minOrder || 0} • ব্যবহৃত ${c.usedCount || 0} বার`, `Min ৳${c.minOrder || 0} • used ${c.usedCount || 0} times`)}</span>
        <span className={`text-xs font-black px-2.5 py-1 rounded-full ${c.isSpecial ? "bg-amber-100 text-amber-700" : "bg-slate-100 text-slate-600"}`}>{c.isSpecial ? L("⭐ Special — সারাজীবন বারবার", "⭐ Special — lifetime, unlimited") : L("👤 এক কাস্টমার জীবনে একবার", "👤 One customer, once in life")}</span>
        <span className={`text-xs font-black px-2.5 py-1 rounded-full ${names.length ? "bg-green-100 text-green-700" : "bg-slate-100 text-slate-600"}`}>
          {names.length ? `🛍️ ${names.join(", ")}` : L("🙈 প্রোডাক্ট নেই — লুকানো special", "🙈 No product — hidden special")}</span>
        <button onClick={() => edit(c)} className="ml-auto bg-purple-100 text-purple-700 font-black text-sm px-4 py-1.5 rounded-full">✏️ {L("প্রোডাক্ট বদলান", "Change products")}</button>
        <button onClick={() => toggleVisible(c)} disabled={!names.length}
          className={`font-black text-sm px-4 py-1.5 rounded-full disabled:opacity-40 ${c.isVisible && names.length ? "bg-blue-100 text-blue-700" : "bg-slate-100 text-slate-600"}`}>{c.isVisible && names.length ? L("👁️ কাস্টমার দেখবে", "👁️ Visible") : L("🙈 লুকানো", "🙈 Hidden")}</button>
        <button onClick={() => toggle(c)} className={`font-black text-sm px-4 py-1.5 rounded-full ${c.isActive ? "bg-green-100 text-green-700" : "bg-red-50 text-red-600"}`}>{c.isActive ? L("✅ চালু", "✅ Active") : L("❌ বন্ধ", "❌ Off")}</button>
        <button onClick={() => remove(c)} title="একদম মুছুন / Delete permanently" aria-label={`Delete coupon ${c.code} permanently`}
          className="bg-red-600 hover:bg-red-700 text-white font-black text-sm px-4 py-1.5 rounded-full">🗑️ {L("মুছুন", "Delete")}</button>
      </div>); })}
      {list.length === 0 && <p className="bg-white rounded-3xl p-8 text-center text-slate-400">{L("কোনো কুপন নেই", "No coupons yet")}</p>}
    </div></div>);
}
